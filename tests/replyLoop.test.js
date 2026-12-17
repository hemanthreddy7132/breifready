import { describe, expect, it } from 'vitest';
import { analyzeRequest } from '../src/engine/extractor.js';
import { buildBriefOutputs } from '../src/engine/briefBuilder.js';
import { matchReply, MAX_REPLY_CHARS, sameValue } from '../src/engine/replyMatcher.js';
import {
  applyReply,
  createChain,
  diffVersions,
  findDuplicateReply,
  formatDiffSummary,
  formatVersionText,
  latestVersion,
  restoreVersion,
  updateLatestManualEdits,
  verifyChain,
  versionOutputs,
} from '../src/engine/versions.js';
import { createLocalStore, STORE_KEY } from '../src/engine/localStore.js';
import { SAMPLE_REQUESTS } from '../src/data/sampleRequests.js';
import { SAMPLE_REPLIES } from '../src/data/sampleReplies.js';

// Requests and replies written for this file (not from the benchmark or the app samples,
// except the last block, which checks the samples themselves).
const REQUEST =
  'We need a booking website for our yoga studio on Webflow with a class schedule page and an online booking calendar. Budget is $4,000. Deadline is May 3, 2027.';
const chainFor = (text = REQUEST) => createChain(text, analyzeRequest(text), new Date('2027-01-01T10:00:00Z'));
const match = (chain, replyText, extra = {}) => {
  const v = latestVersion(chain);
  const questions = versionOutputs(v).questions;
  return matchReply({ version: v, replyText, openQuestions: questions, ...extra });
};
const acceptAll = (m) => ({
  accepted: new Set([...m.updates, ...m.newScope].map((p) => p.id)),
  choices: Object.fromEntries(m.changes.map((p) => [p.id, 'reply'])),
});
const update = (m, key) => m.updates.find((p) => p.decisionKey === key);

describe('Reply matcher: answers for open decisions', () => {
  it('finds settled answers, each quoting the reply exactly', () => {
    const reply = 'We will supply all photos and copy. Includes 3 rounds of revisions. Hosting on Netlify.';
    const m = match(chainFor(), reply);
    for (const key of ['contentSupply', 'revisions', 'hostingDomain']) {
      const p = update(m, key);
      expect(p, key).toBeTruthy();
      expect(p.toStatus).toBe('Confirmed');
      for (const q of p.quotes) expect(reply.toLowerCase()).toContain(q.toLowerCase());
    }
  });

  it('keeps hedged and asked answers Unclear', () => {
    const m = match(chainFor(), 'Probably 2 rounds of revisions. Could you host it on Netlify?');
    expect(update(m, 'revisions').toStatus).toBe('Unclear');
    expect(update(m, 'hostingDomain').toStatus).toBe('Unclear');
  });

  it('uses the question number as a hint for terse answers, but never for vague ones', () => {
    const chain = chainFor();
    const questions = versionOutputs(latestVersion(chain)).questions;
    const iContent = questions.findIndex((q) => q.decisionKey === 'contentSupply') + 1;
    const iDesign = questions.findIndex((q) => q.decisionKey === 'designStyle') + 1;
    const reply = `${iContent}. our studio manager sends the text\n${iDesign}. something modern`;
    const m = match(chain, reply);
    expect(update(m, 'contentSupply')).toMatchObject({ toStatus: 'Confirmed', matchedBy: 'question-hint', quotes: ['our studio manager sends the text'] });
    expect(update(m, 'designStyle').toStatus).toBe('Unclear');
  });

  it('uses "Label: answer" lines as hints', () => {
    const m = match(chainFor(), 'Revisions: two rounds\nUsers: studio owner and members');
    expect(update(m, 'revisions')).toMatchObject({ toStatus: 'Confirmed', quotes: ['two rounds'] });
  });

  it('does not match uninformative or unrelated replies (must-not-match)', () => {
    for (const reply of ['Thanks, sounds good!', '1. yes\n2. ok', 'Our cat is called Pixel.', 'Label: whatever']) {
      const m = match(chainFor(), reply);
      expect(m.nothingMatched, reply).toBe(true);
    }
  });

  it('reports empty and too-long replies without matching', () => {
    expect(match(chainFor(), '   ').status).toBe('empty');
    expect(match(chainFor(), 'a'.repeat(MAX_REPLY_CHARS + 1)).status).toBe('too-long');
  });

  it('treats HTML in a reply as plain text', () => {
    const reply = '<script>alert(1)</script> Includes 2 rounds of revisions. <img src=x onerror=alert(2)>';
    const p = update(match(chainFor(), reply), 'revisions');
    expect(p.quotes).toEqual(['Includes 2 rounds of revisions']);
  });

  it('handles broken English answers', () => {
    const m = match(chainFor(), 'my sister give all photo and text. 2 revision round ok');
    expect(update(m, 'revisions')?.toStatus).toBe('Confirmed');
  });
});

describe('Reply matcher: contradictions and new scope', () => {
  it('flags a different value for a Confirmed decision as a change with both quotes', () => {
    const m = match(chainFor(), 'Small update: the deadline is June 20, 2027 now.');
    const c = m.changes.find((p) => p.decisionKey === 'deadline');
    expect(c.fromQuotes[0]).toContain('May 3, 2027');
    expect(c.quotes[0]).toContain('June 20, 2027');
    expect(m.updates.find((p) => p.decisionKey === 'deadline')).toBeUndefined();
  });

  it('does not flag the same value restated as a change (must-not-match)', () => {
    const m = match(chainFor(), 'Just confirming the budget is $4,000 and we use Webflow.');
    expect(m.changes).toEqual([]);
  });

  it('flags a hedge on a confirmed value as a change to Unclear', () => {
    const c = match(chainFor(), 'The budget might be $5,000 instead.').changes.find((p) => p.decisionKey === 'budget');
    expect(c.toStatus).toBe('Unclear');
  });

  it('lists features beyond a settled feature list as new scope, and a negated feature as removal', () => {
    const m = match(chainFor(), 'We also need a waitlist button. We no longer need the booking calendar.');
    expect(m.newScope.map((s) => s.value)).toContain('waitlist button');
    const removal = m.changes.find((p) => p.change === 'remove');
    expect(removal.featureQuote.toLowerCase()).toContain('booking calendar');
  });

  it('lists a new constraint as new scope', () => {
    const m = match(chainFor(), 'The site must meet WCAG 2.1 AA.');
    expect(m.newScope.some((s) => s.category === 'constraint')).toBe(true);
  });

  it('does not list a feature already in the request as new scope (must-not-match)', () => {
    expect(match(chainFor(), 'The booking calendar is the most important part.').newScope).toEqual([]);
  });

  it('moves AI proposals whose quote is not in the reply to "could not be verified"', () => {
    const m = match(chainFor(), 'Includes 2 rounds of revisions.', {
      aiProposals: [
        { decisionKey: 'hostingDomain', label: 'Confirmed', quote: 'Hosting on AWS', title: 'Hosting' },
        { decisionKey: 'contentSupply', label: 'Confirmed', quote: '2 rounds', title: 'Content' },
      ],
    });
    expect(m.unverified.map((u) => u.quote)).toContain('Hosting on AWS');
    expect(update(m, 'hostingDomain')).toBeUndefined();
    expect(update(m, 'contentSupply')).toMatchObject({ matchedBy: 'ai', quotes: ['2 rounds'] });
  });

  it('sameValue compares answers loosely', () => {
    expect(sameValue('Budget is $4,000', '$4,000')).toBe(true);
    expect(sameValue('May 3, 2027', 'June 20, 2027')).toBe(false);
  });
});

describe('Versions: apply, duplicate, restore, diff', () => {
  const reply = 'Includes 3 rounds of revisions. We will supply all photos and copy. Deadline is June 20, 2027. We also need a waitlist button.';

  it('creates version 2 only from accepted proposals, and open questions shrink', () => {
    const chain = chainFor();
    const m = match(chain, reply);
    const before = versionOutputs(latestVersion(chain)).questions.length;
    const onlyRevisions = new Set([update(m, 'revisions').id]);
    const r = applyReply(chain, { replyText: reply, match: m, accepted: onlyRevisions, now: new Date('2027-01-02T10:00:00Z') });
    expect(r.version.number).toBe(2);
    expect(r.version.label).toBe('Client reply 1');
    const out = versionOutputs(r.version);
    expect(out.briefFields.find((f) => f.key === 'revisions').value).toBe('Includes 3 rounds of revisions');
    expect(out.briefFields.find((f) => f.key === 'contentSupply').value).toBe('To be confirmed');
    expect(out.briefFields.find((f) => f.key === 'deadline').value).toContain('May 3, 2027');
    expect(out.questions.length).toBe(before - 1);
  });

  it('applies a chosen change and new scope; rejected items change nothing', () => {
    const chain = chainFor();
    const m = match(chain, reply);
    const r = applyReply(chain, { replyText: reply, match: m, ...acceptAll(m) });
    const out = versionOutputs(r.version);
    expect(out.briefFields.find((f) => f.key === 'deadline').value).toBe('Deadline is June 20, 2027');
    expect(out.briefFields.find((f) => f.key === 'featureList').value).toContain('waitlist button');
    const kept = applyReply(chain, { replyText: reply, match: m, accepted: new Set([update(m, 'revisions').id]), choices: { [m.changes[0].id]: 'keep' } });
    expect(versionOutputs(kept.version).briefFields.find((f) => f.key === 'deadline').value).toContain('May 3, 2027');
  });

  it('refuses nothing-accepted and the same reply twice (no duplicate version)', () => {
    const chain = chainFor();
    const m = match(chain, reply);
    expect(applyReply(chain, { replyText: reply, match: m }).error).toBe('nothing-accepted');
    const r = applyReply(chain, { replyText: reply, match: m, ...acceptAll(m) });
    const again = applyReply(r.chain, { replyText: `  ${reply.toUpperCase()}\n`, match: m, ...acceptAll(m) });
    expect(again).toEqual({ error: 'duplicate-reply', versionNumber: 2 });
    expect(findDuplicateReply(r.chain, reply)).toBe(2);
  });

  it('never applies a proposal whose quote is not in the reply', () => {
    const chain = chainFor();
    const m = match(chain, reply);
    const forged = { ...m, updates: [{ ...update(m, 'revisions'), quotes: ['Includes 9 rounds of revisions'] }] };
    expect(applyReply(chain, { replyText: reply, match: forged, accepted: new Set([forged.updates[0].id]) }).error).toBe('nothing-accepted');
  });

  it('restores an earlier version as a new version', () => {
    const chain = chainFor();
    const m = match(chain, reply);
    const r = applyReply(chain, { replyText: reply, match: m, ...acceptAll(m) });
    const restored = restoreVersion(r.chain, 1);
    expect(restored.version).toMatchObject({ number: 3, label: 'Restored version 1' });
    expect(versionOutputs(restored.version).briefFields.find((f) => f.key === 'deadline').value).toContain('May 3, 2027');
    expect(restoreVersion(r.chain, 2).error).toBe('nothing-to-restore');
  });

  it('diffs two versions: resolved, changed, new scope, still open, with quotes', () => {
    const chain = chainFor();
    const m = match(chain, reply);
    const r = applyReply(chain, { replyText: reply, match: m, ...acceptAll(m) });
    const [v1, v2] = r.chain.versions;
    const d = diffVersions(v1, v2);
    expect(d.rows.find((x) => x.key === 'revisions').category).toBe('resolved');
    expect(d.rows.find((x) => x.key === 'deadline').category).toBe('changed');
    expect(d.rows.find((x) => x.key === 'designStyle').category).toBe('open');
    expect(d.newScope.map((it) => it.quote)).toContain('waitlist button');
    const text = formatDiffSummary(d, v1, v2);
    expect(text).toContain('WHAT CHANGED SINCE VERSION 1');
    expect(text).toContain('"Deadline is June 20, 2027"');
    expect(formatVersionText(v2, versionOutputs(v2), { markdown: true })).toContain('# Version 2');
  });

  it('re-verifies stored chains: forged quotes are dropped and their decision reopened', () => {
    const chain = chainFor();
    const m = match(chain, reply);
    const r = applyReply(chain, { replyText: reply, match: m, ...acceptAll(m) });
    const forged = JSON.parse(JSON.stringify(r.chain));
    forged.versions[1].items.find((it) => it.decisionKey === 'revisions' && it.label === 'Confirmed').quote = 'unlimited revisions';
    const checked = verifyChain(forged);
    expect(checked.dropped).toBe(1);
    expect(checked.chain.versions[1].decisions.find((d) => d.key === 'revisions').status).toBe('Missing');
    expect(verifyChain(r.chain).dropped).toBe(0);
    expect(verifyChain({ schema: 99 })).toBeNull();
    expect(verifyChain(null)).toBeNull();
  });
});

describe('Local store', () => {
  const memoryStorage = () => {
    const m = new Map();
    return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), m };
  };

  it('saves, loads and clears through localStorage when IndexedDB is missing', async () => {
    const ls = memoryStorage();
    const store = createLocalStore({ indexedDB: null, localStorage: ls });
    expect((await store.save({ a: 1 })).ok).toBe(true);
    expect((await store.load()).data).toEqual({ a: 1 });
    await store.clear();
    expect(ls.m.has(STORE_KEY)).toBe(false);
    expect((await store.load()).data).toBeNull();
  });

  it('reports a full store instead of throwing', async () => {
    const full = { getItem: () => null, removeItem: () => {}, setItem: () => { const e = new Error('full'); e.name = 'QuotaExceededError'; throw e; } };
    const res = await createLocalStore({ indexedDB: null, localStorage: full }).save({ big: 'x' });
    expect(res).toMatchObject({ ok: false, error: 'full' });
  });

  it('reports unavailable storage instead of throwing', async () => {
    const store = createLocalStore({ indexedDB: null, localStorage: null });
    expect(store.available).toBe(false);
    expect((await store.save({})).ok).toBe(false);
    expect((await store.load()).ok).toBe(false);
  });

  it('falls back to localStorage when IndexedDB fails', async () => {
    const brokenIdb = { open: () => { throw new Error('denied'); } };
    const ls = memoryStorage();
    const store = createLocalStore({ indexedDB: brokenIdb, localStorage: ls });
    expect(await store.save({ v: 2 })).toMatchObject({ ok: true, backend: 'localStorage' });
    expect((await store.load()).data).toEqual({ v: 2 });
  });
});

describe('Sample replies (one click each)', () => {
  it.each(SAMPLE_REQUESTS.map((s) => [s.id, s]))('%s has a reply that produces verified proposals', (id, sample) => {
    const reply = SAMPLE_REPLIES[id];
    expect(reply).toBeTruthy();
    const a = analyzeRequest(sample.text);
    const m = matchReply({ version: a, replyText: reply.text, openQuestions: buildBriefOutputs(a.items, a.decisions).questions });
    expect(m.nothingMatched).toBe(false);
    expect(m.unverified).toEqual([]);
    for (const p of [...m.updates, ...m.changes, ...m.newScope]) {
      for (const q of p.quotes) expect(reply.text.toLowerCase()).toContain(q.toLowerCase());
    }
  });

  it('"live in both app stores" is not read as a deliverable (defect fixed in Stage 2)', () => {
    expect(analyzeRequest('It is live in both app stores.').decisions.find((d) => d.key === 'deliverable').status).toBe('Missing');
  });
});

describe('Manual edit preservation across reply imports, restore and diff (Phase 1)', () => {
  const fieldVal = (outputs, key) => outputs.briefFields.find((f) => f.key === key)?.value;

  it('preserves manual brief edits and custom checklist items across applyReply(), while letting accepted reply updates replace only the updated decision', () => {
    const baseChain = chainFor();
    const editedChain = updateLatestManualEdits(baseChain, {
      briefOverrides: {
        budget: '$4,000 fixed (milestone-based)',
        hostingDomain: 'Client will confirm registrar',
        designStyle: 'Keep mobile view ultra-fast.',
      },
      customChecklist: [
        { id: 'manual-1', text: 'Deliverable: custom yoga intake PDF', quote: 'Manual edit', done: true },
      ],
    });

    const v1Outputs = versionOutputs(latestVersion(editedChain));
    expect(fieldVal(v1Outputs, 'budget')).toBe('$4,000 fixed (milestone-based)');
    expect(fieldVal(v1Outputs, 'designStyle')).toBe('Keep mobile view ultra-fast.');
    expect(v1Outputs.checklist.some((c) => c.id === 'manual-1')).toBe(true);

    // Client reply settles hostingDomain & revisions, does NOT touch budget or designStyle
    const replyText = 'Hosting will be on Webflow and we already own yogastudio.example. Includes 2 rounds of revisions.';
    const latest = latestVersion(editedChain);
    const match = matchReply({
      version: latest,
      replyText,
      openQuestions: v1Outputs.questions,
    });
    const accepted = new Set(match.updates.map((u) => u.id));
    const applied = applyReply(
      editedChain,
      { replyText, match, accepted },
      new Date('2027-01-02T10:00:00Z')
    );
    expect(applied.error).toBeUndefined();
    const v2Chain = applied.chain;

    const v2 = latestVersion(v2Chain);
    const v2Outputs = versionOutputs(v2);

    // Unrelated manual brief edits and custom checklist items SURVIVED
    expect(fieldVal(v2Outputs, 'budget')).toBe('$4,000 fixed (milestone-based)');
    expect(fieldVal(v2Outputs, 'designStyle')).toBe('Keep mobile view ultra-fast.');
    expect(v2Outputs.checklist.some((c) => c.id === 'manual-1' && c.done === true)).toBe(true);

    // Explicitly updated decision reflects the new client reply quote instead of stale manual placeholder
    expect(fieldVal(v2Outputs, 'hostingDomain')).toContain('yogastudio.example');
    expect(fieldVal(v2Outputs, 'revisions')).toContain('2 rounds of revisions');

    // Diff detects manual edit differences when v2 is edited further
    const v2EditedChain = updateLatestManualEdits(v2Chain, {
      ...v2.manualEdits,
      briefOverrides: {
        ...v2.manualEdits.briefOverrides,
        budget: '$4,500 updated manually',
      },
      customChecklist: [
        ...v2.manualEdits.customChecklist,
        { id: 'manual-2', text: 'Custom SEO checklist', quote: 'Manual edit', done: false },
      ],
    });
    const diff = diffVersions(v2EditedChain.versions[0], latestVersion(v2EditedChain));
    expect(diff.addedChecklist.map((c) => c.text)).toContain('Custom SEO checklist');
    const budgetRow = diff.rows.find((r) => r.key === 'budget');
    expect(budgetRow.category).toBe('changed');
    expect(budgetRow.from.manualEdit).toBe('$4,000 fixed (milestone-based)');
    expect(budgetRow.to.manualEdit).toBe('$4,500 updated manually');

    // Restoring v1 restores v1's manual edits (budget back to $4,000 fixed, no manual-2 item)
    const restored = restoreVersion(v2EditedChain, 1, new Date('2027-01-03T10:00:00Z'));
    expect(restored.error).toBeUndefined();
    const v3Chain = restored.chain;
    const v3Outputs = versionOutputs(latestVersion(v3Chain));
    expect(fieldVal(v3Outputs, 'budget')).toBe('$4,000 fixed (milestone-based)');
    expect(v3Outputs.checklist.some((c) => c.id === 'manual-1')).toBe(true);
    expect(v3Outputs.checklist.some((c) => c.id === 'manual-2')).toBe(false);

    // verifyChain preserves manualEdits across serialization/rehydration
    const rehydrated = verifyChain(JSON.parse(JSON.stringify(v3Chain)));
    expect(rehydrated.chain).toBeTruthy();
    expect(rehydrated.dropped).toBe(0);
    expect(latestVersion(rehydrated.chain).manualEdits.briefOverrides.budget).toBe('$4,000 fixed (milestone-based)');
    expect(latestVersion(rehydrated.chain).manualEdits.customChecklist).toHaveLength(1);
  });
});
