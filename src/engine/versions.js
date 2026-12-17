/**
 * Version history for the client reply loop (Stage 2).
 *
 * A chain belongs to one original request. Version 1 is the original review; every accepted reply
 * creates the next version. A version holds the 12 decisions and the verified items, so the brief,
 * checklist and questions are regenerated from it with the same builder as Round 2.
 * Pure functions only: storage lives in localStore.js.
 */
import { FIXED_DECISIONS } from '../data/decisionList.js';
import { buildBriefOutputs } from './briefBuilder.js';
import { isExactGroundedQuote, recoverOriginalCasing } from './validator.js';
import { normalizeInputText } from './sanitize.js';
import { replyKey } from './replyMatcher.js';

export const CHAIN_SCHEMA = 1;
const DECISION_BY_KEY = new Map(FIXED_DECISIONS.map((d) => [d.key, d]));
const clone = (x) => JSON.parse(JSON.stringify(x));

export function emptyManualEdits() {
  return {
    briefOverrides: {},
    customChecklist: [],
    checklistEdits: {},
  };
}

export function normalizeManualEdits(raw) {
  const base = emptyManualEdits();
  if (!raw || typeof raw !== 'object') return base;

  if (raw.briefOverrides && typeof raw.briefOverrides === 'object' && !Array.isArray(raw.briefOverrides)) {
    for (const [k, v] of Object.entries(raw.briefOverrides)) {
      if (typeof k === 'string' && typeof v === 'string') {
        base.briefOverrides[k] = v;
      }
    }
  }

  if (Array.isArray(raw.customChecklist)) {
    base.customChecklist = raw.customChecklist
      .filter((it) => it && typeof it === 'object' && typeof it.id === 'string' && typeof it.text === 'string')
      .map((it) => ({
        id: it.id,
        text: it.text,
        quote: typeof it.quote === 'string' ? it.quote : '',
        done: Boolean(it.done),
      }));
  }

  if (raw.checklistEdits && typeof raw.checklistEdits === 'object' && !Array.isArray(raw.checklistEdits)) {
    for (const [id, patch] of Object.entries(raw.checklistEdits)) {
      if (!patch || typeof patch !== 'object') continue;
      const clean = {};
      if (typeof patch.text === 'string') clean.text = patch.text;
      if (typeof patch.done === 'boolean') clean.done = patch.done;
      if (patch.removed === true) clean.removed = true;
      if (Object.keys(clean).length) base.checklistEdits[id] = clean;
    }
  }

  return base;
}

export function hasAnyManualEdits(edits) {
  if (!edits || typeof edits !== 'object') return false;
  return (
    Object.keys(edits.briefOverrides || {}).length > 0 ||
    (edits.customChecklist || []).length > 0 ||
    Object.keys(edits.checklistEdits || {}).length > 0
  );
}

/** Applies manual brief field overrides and custom/edited checklist items onto derived outputs. */
export function applyManualEditsToOutputs(outputs, rawEdits) {
  const edits = normalizeManualEdits(rawEdits);
  if (!hasAnyManualEdits(edits)) return outputs;

  const briefFields = outputs.briefFields.map((f) => {
    if (!Object.prototype.hasOwnProperty.call(edits.briefOverrides, f.key)) return f;
    const nextValue = edits.briefOverrides[f.key];
    return {
      ...f,
      value: nextValue,
      confirmed: nextValue.trim() !== 'To be confirmed',
      edited: true,
    };
  });

  const checklist = [];
  for (const item of outputs.checklist) {
    const patch = edits.checklistEdits[item.id];
    if (patch?.removed) continue;
    checklist.push({
      ...item,
      text: patch?.text !== undefined ? patch.text : item.text,
      done: patch?.done !== undefined ? patch.done : item.done,
    });
  }
  for (const custom of edits.customChecklist) {
    if (!checklist.some((c) => c.id === custom.id)) {
      checklist.push({ ...custom });
    }
  }

  return {
    ...outputs,
    briefFields,
    checklist,
  };
}

export function latestVersion(chain) {
  return chain?.versions?.[chain.versions.length - 1] || null;
}

export function createChain(requestText, analysis, now = new Date(), manualEdits = null) {
  const createdAt = now.toISOString();
  const edits = normalizeManualEdits(manualEdits);
  return {
    schema: CHAIN_SCHEMA,
    chainId: `chain-${now.getTime().toString(36)}`,
    requestText: normalizeInputText(requestText),
    createdAt,
    versions: [
      {
        number: 1,
        label: 'Original review',
        createdAt,
        replyText: '',
        replyKey: '',
        items: clone(analysis.items),
        decisions: clone(analysis.decisions),
        manualEdits: edits,
        applied: [],
      },
    ],
  };
}

export function normalizeAcknowledgedScopeIds(raw) {
  if (!Array.isArray(raw)) return [];
  const seen = new Set();
  const out = [];
  for (const id of raw) {
    if (typeof id === 'string' && id.trim() && !seen.has(id.trim())) {
      seen.add(id.trim());
      out.push(id.trim().slice(0, 120));
    }
  }
  return out;
}

const VALID_CONFLICT_STATES = new Set(['open', 'flagged', 'keep_a', 'keep_b']);
export function normalizeConflictResolutions(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [k, v] of Object.entries(raw)) {
    if (typeof k === 'string' && k.trim() && VALID_CONFLICT_STATES.has(v)) {
      out[k.trim().slice(0, 120)] = v;
    }
  }
  return out;
}

/** Updates the latest version's manual edits in-place (preserving version history). */
export function updateLatestManualEdits(chain, manualEdits) {
  if (!chain || !Array.isArray(chain.versions) || !chain.versions.length) return chain;
  const edits = normalizeManualEdits(manualEdits);
  const versions = chain.versions.slice();
  const lastIdx = versions.length - 1;
  versions[lastIdx] = { ...versions[lastIdx], manualEdits: edits };
  return { ...chain, versions };
}

/** Version number whose reply is the same text, or null. */
export function findDuplicateReply(chain, replyText) {
  const key = replyKey(replyText);
  if (!key) return null;
  const hit = (chain?.versions || []).find((v) => v.replyKey && v.replyKey === key);
  return hit ? hit.number : null;
}

function missingItem(def) {
  return {
    id: `missing-${def.key}`,
    label: 'Missing',
    title: `Missing: ${def.title}`,
    quote: '',
    note: def.missingNote,
    question: def.missingQuestion,
    priority: def.priority,
    category: 'decision',
    decisionKey: def.key,
    source: 'rules',
  };
}

function reopenDecision(decisions, items, key) {
  const def = DECISION_BY_KEY.get(key);
  const i = decisions.findIndex((d) => d.key === key);
  decisions[i] = { ...decisions[i], status: 'Missing', quote: '', quotes: [], note: def.missingNote, question: def.missingQuestion, source: 'reply' };
  if (!items.some((it) => it.decisionKey === key && (it.label === 'Missing' || it.label === 'Unclear'))) items.push(missingItem(def));
}

/**
 * Applies the accepted proposals and returns { chain, version } or { error }.
 * `accepted` is a Set of proposal ids; for changes, `choices` maps id -> 'reply' | 'keep'.
 * Errors: 'empty-reply' | 'duplicate-reply' (with `versionNumber`) | 'nothing-accepted'.
 */
export function applyReply(chain, { replyText, match, accepted = new Set(), choices = {}, label = '', now = new Date(), manualEdits = null }) {
  const text = normalizeInputText(replyText);
  if (!text.trim()) return { error: 'empty-reply' };
  const dup = findDuplicateReply(chain, text);
  if (dup) return { error: 'duplicate-reply', versionNumber: dup };

  const chosen = [
    ...match.updates.filter((p) => accepted.has(p.id)),
    ...match.newScope.filter((p) => accepted.has(p.id)),
    ...match.changes.filter((p) => choices[p.id] === 'reply'),
  ].filter((p) => p.verified && p.quotes.length && p.quotes.every((q) => isExactGroundedQuote(text, q)));
  if (!chosen.length) return { error: 'nothing-accepted' };

  const prev = latestVersion(chain);
  const n = prev.number + 1;
  const items = clone(prev.items);
  const decisions = clone(prev.decisions);
  const tag = { source: 'reply', sourceText: 'reply', sourceVersion: n, verified: true };
  const setDecision = (key, patch) => {
    const i = decisions.findIndex((d) => d.key === key);
    decisions[i] = { ...decisions[i], ...patch };
  };
  const dropOpen = (key) => {
    for (let i = items.length - 1; i >= 0; i -= 1) {
      if (items[i].decisionKey === key && (items[i].label === 'Missing' || items[i].label === 'Unclear')) items.splice(i, 1);
    }
  };
  const dropConfirmed = (key) => {
    for (let i = items.length - 1; i >= 0; i -= 1) {
      if (items[i].decisionKey === key && items[i].label === 'Confirmed' && items[i].category !== 'feature') items.splice(i, 1);
    }
  };

  for (const p of chosen) {
    const key = p.decisionKey;
    const def = key ? DECISION_BY_KEY.get(key) : null;
    const quotes = p.quotes.map((q) => recoverOriginalCasing(text, q));

    if (p.kind === 'newScope') {
      items.push({
        id: `v${n}-scope-${items.length}`,
        label: 'Confirmed',
        title: p.category === 'feature' ? `Feature: ${quotes[0]}` : p.title,
        quote: quotes[0],
        note: `New scope from the client's reply (version ${n}).`,
        question: '',
        priority: 'high',
        category: p.category,
        decisionKey: p.category === 'feature' ? 'featureList' : null,
        newScope: true,
        ...tag,
      });
      continue;
    }

    if (p.change === 'remove') {
      const idx = items.findIndex((it) => it.category === 'feature' && it.label === 'Confirmed' && it.quote === p.featureQuote);
      if (idx !== -1) items.splice(idx, 1);
      if (!items.some((it) => it.category === 'feature' && it.label === 'Confirmed')) reopenDecision(decisions, items, 'featureList');
      else {
        const remaining = items.filter((it) => it.category === 'feature' && it.label === 'Confirmed').map((it) => it.quote);
        setDecision('featureList', { quote: remaining.join(', '), quotes: remaining });
      }
      items.push({ id: `v${n}-removed-${items.length}`, label: 'Confirmed', title: `Removed from scope: ${p.featureQuote}`, quote: quotes[0], note: `The client removed "${p.featureQuote}" (version ${n}).`, question: '', priority: 'medium', category: 'removed', decisionKey: null, ...tag });
      continue;
    }

    if (p.toStatus === 'Confirmed') {
      dropOpen(key);
      if (key === 'featureList') {
        quotes.forEach((q, i) =>
          items.push({ id: `v${n}-feature-${i}`, label: 'Confirmed', title: `Feature: ${q}`, quote: q, note: `Confirmed by the client's reply (version ${n}).`, question: '', priority: 'blocking', category: 'feature', decisionKey: 'featureList', ...tag })
        );
        const all = items.filter((it) => it.category === 'feature' && it.label === 'Confirmed').map((it) => it.quote);
        setDecision('featureList', { status: 'Confirmed', quote: all.join(', '), quotes: all, note: `Feature list confirmed by the client's reply (version ${n}).`, question: '', source: 'reply', sourceVersion: n });
      } else {
        dropConfirmed(key);
        items.push({ id: `v${n}-${key}`, label: 'Confirmed', title: `${def.title}: ${quotes[0]}`, quote: quotes[0], note: `Confirmed by the client's reply (version ${n}).`, question: '', priority: def.priority, category: key, decisionKey: key, ...tag });
        setDecision(key, { status: 'Confirmed', quote: quotes[0], note: `Confirmed by the client's reply (version ${n}).`, question: '', source: 'reply', sourceVersion: n });
      }
      continue;
    }

    // Unclear: the client answered without settling it. The decision stays open; the quote is kept.
    if (p.kind === 'change') {
      if (key === 'featureList') continue;
      dropConfirmed(key);
      reopenDecision(decisions, items, key);
    }
    quotes.forEach((q, i) =>
      items.push({ id: `v${n}-unclear-${key}-${i}`, label: 'Unclear', title: `Not settled in reply: ${def.title}`, quote: q, note: p.note || `The reply did not settle this (version ${n}).`, question: `Please confirm: ${def.missingQuestion}`, priority: def.priority, category: 'reply-unclear', decisionKey: key, ...tag })
    );
    const dec = decisions.find((d) => d.key === key);
    setDecision(key, { relatedUnclearQuotes: [...new Set([...(dec.relatedUnclearQuotes || []), ...quotes])] });
  }

  // Preserve manual edits from the previous version (or current UI), dropping brief overrides
  // only for decisions explicitly updated by an accepted reply item.
  const nextManualEdits = normalizeManualEdits(manualEdits ?? prev.manualEdits);
  for (const p of chosen) {
    if (p.decisionKey && Object.prototype.hasOwnProperty.call(nextManualEdits.briefOverrides, p.decisionKey)) {
      delete nextManualEdits.briefOverrides[p.decisionKey];
    }
  }

  const version = {
    number: n,
    label: String(label || '').trim().slice(0, 60) || `Client reply ${n - 1}`,
    createdAt: now.toISOString(),
    replyText: text,
    replyKey: replyKey(text),
    items,
    decisions,
    manualEdits: nextManualEdits,
    applied: chosen.map((p) => ({ kind: p.kind, change: p.change || null, decisionKey: p.decisionKey, title: p.title, fromValue: p.fromValue || '', toStatus: p.toStatus, quotes: p.quotes })),
    basedOn: prev.number,
  };
  return { chain: { ...chain, versions: [...chain.versions, version] }, version };
}

/** Restores version `number` as a new latest version. */
export function restoreVersion(chain, number, now = new Date()) {
  const src = chain.versions.find((v) => v.number === number);
  const prev = latestVersion(chain);
  if (!src || src.number === prev.number) return { error: 'nothing-to-restore' };
  const version = {
    ...clone(src),
    number: prev.number + 1,
    label: `Restored version ${src.number}`,
    createdAt: now.toISOString(),
    replyText: '',
    replyKey: '',
    applied: [{ kind: 'restore', fromVersion: src.number }],
    basedOn: src.number,
  };
  return { chain: { ...chain, versions: [...chain.versions, version] }, version };
}

export function versionOutputs(version) {
  const base = buildBriefOutputs(version.items, version.decisions);
  return applyManualEditsToOutputs(base, version.manualEdits);
}

function decisionSnapshot(version, key) {
  const dec = version.decisions.find((d) => d.key === key);
  const open = !dec || dec.status !== 'Confirmed';
  let quotes;
  if (open) quotes = version.items.filter((it) => it.label === 'Unclear' && it.decisionKey === key && it.quote).map((it) => it.quote);
  else if (key === 'featureList') quotes = version.items.filter((it) => it.label === 'Confirmed' && it.category === 'feature').map((it) => it.quote);
  else quotes = [dec.quote];
  const manualOverride = version.manualEdits?.briefOverrides?.[key];
  return {
    status: open ? (quotes.length ? 'Unclear' : 'Missing') : 'Confirmed',
    value: open ? '' : quotes.join(', '),
    quotes,
    ...(manualOverride !== undefined ? { manualEdit: manualOverride } : {}),
  };
}

/** Compares two versions decision by decision, plus new scope and manual edits in between. */
export function diffVersions(a, b) {
  const rows = FIXED_DECISIONS.map((def) => {
    const from = decisionSnapshot(a, def.key);
    const to = decisionSnapshot(b, def.key);
    let category = 'unchanged';
    if (from.status !== 'Confirmed' && to.status === 'Confirmed') category = 'resolved';
    else if (from.status === 'Confirmed' && to.status !== 'Confirmed') category = 'reopened';
    else if (from.status !== 'Confirmed' && to.status !== 'Confirmed') category = 'open';
    else if (from.value.toLowerCase() !== to.value.toLowerCase()) category = 'changed';

    if (category === 'unchanged' && (from.manualEdit || '') !== (to.manualEdit || '')) {
      category = 'changed';
    }
    return { key: def.key, title: def.title, category, from, to };
  });
  const aIds = new Set(a.items.map((it) => it.id));
  const bIds = new Set(b.items.map((it) => it.id));
  const newScope = b.items.filter((it) => it.newScope && !aIds.has(it.id));
  const removedScope = a.items.filter((it) => it.newScope && !bIds.has(it.id));

  const aEdits = normalizeManualEdits(a.manualEdits);
  const bEdits = normalizeManualEdits(b.manualEdits);
  const aCustomIds = new Set(aEdits.customChecklist.map((c) => c.id));
  const bCustomIds = new Set(bEdits.customChecklist.map((c) => c.id));
  const addedChecklist = bEdits.customChecklist.filter((c) => !aCustomIds.has(c.id));
  const removedChecklist = aEdits.customChecklist.filter((c) => !bCustomIds.has(c.id));

  const count = (c) => rows.filter((r) => r.category === c).length;
  return {
    a: a.number,
    b: b.number,
    rows,
    newScope,
    removedScope,
    addedChecklist,
    removedChecklist,
    counts: {
      resolved: count('resolved'),
      changed: count('changed'),
      reopened: count('reopened'),
      open: count('open'),
      newScope: newScope.length,
      customChecklist: addedChecklist.length,
    },
  };
}

const q = (list) => list.map((x) => `"${x}"`).join(', ');

export function formatDiffSummary(diff, a, b) {
  const lines = [`WHAT CHANGED SINCE VERSION ${a.number} (${a.label}) — NOW VERSION ${b.number} (${b.label})`, '='.repeat(60)];
  const section = (title, rows, render) => {
    lines.push('', `${title} (${rows.length})`);
    if (!rows.length) lines.push('- none');
    rows.forEach((r) => lines.push(render(r)));
  };
  section('Resolved', diff.rows.filter((r) => r.category === 'resolved'), (r) => `- ${r.title}: ${q(r.to.quotes)}`);
  section('Changed', diff.rows.filter((r) => r.category === 'changed'), (r) => `- ${r.title}: ${q(r.from.quotes)} -> ${q(r.to.quotes)}`);
  section('Reopened', diff.rows.filter((r) => r.category === 'reopened'), (r) => `- ${r.title}: was ${q(r.from.quotes)}${r.to.quotes.length ? `, now unclear: ${q(r.to.quotes)}` : ''}`);
  section('New scope added', diff.newScope, (it) => `- ${it.title.replace(/^Feature: /, 'Feature: ')} (quote: "${it.quote}")`);
  section('Still open', diff.rows.filter((r) => r.category === 'open'), (r) => `- ${r.title}${r.to.quotes.length ? `: client said ${q(r.to.quotes)}` : ''}`);
  return lines.join('\n');
}

/** Plain-text export of one version's outputs. */
export function formatVersionText(version, outputs, { markdown = false } = {}) {
  const h = (t) => (markdown ? `## ${t}` : `${t}\n${'-'.repeat(t.length)}`);
  const lines = [markdown ? `# Version ${version.number}: ${version.label}` : `VERSION ${version.number}: ${version.label}`, `Created ${version.createdAt}`, ''];
  lines.push(h('Brief'));
  outputs.briefFields.forEach((f) => lines.push(`${markdown ? '- **' : ''}${f.label}${markdown ? '**' : ''}: ${f.value}`));
  lines.push('', h('Checklist'));
  if (!outputs.checklist.length) lines.push('No confirmed deliverables yet.');
  outputs.checklist.forEach((c) => lines.push(`- [${c.done ? 'x' : ' '}] ${c.text}`));
  lines.push('', h('Open questions'));
  if (!outputs.questions.length) lines.push('No open questions for the client.');
  outputs.questions.forEach((qq, i) => lines.push(`${i + 1}. ${qq.question}`));
  return lines.join('\n');
}

/**
 * Re-checks a chain read from storage: shape, and every reply quote against the reply of the
 * version that introduced it. Items that fail are removed and their decision reopened.
 * Returns { chain, dropped } or null if the data is not a usable chain.
 */
export function verifyChain(raw) {
  if (!raw || raw.schema !== CHAIN_SCHEMA || typeof raw.requestText !== 'string' || !Array.isArray(raw.versions) || !raw.versions.length) return null;
  const chain = clone(raw);
  let dropped = 0;
  const replyOf = new Map(chain.versions.map((v) => [v.number, typeof v.replyText === 'string' ? v.replyText : '']));
  for (const v of chain.versions) {
    if (!Array.isArray(v.items) || !Array.isArray(v.decisions) || v.decisions.length !== FIXED_DECISIONS.length) return null;
    v.items = v.items.filter((it) => {
      if (it.label !== 'Confirmed' && it.label !== 'Unclear') return true;
      const source = it.sourceText === 'reply' ? replyOf.get(it.sourceVersion) || '' : chain.requestText;
      const ok = it.source === 'ai-rejected' || isExactGroundedQuote(source, it.quote);
      if (!ok) dropped += 1;
      return ok;
    });
    for (const d of v.decisions) {
      if (d.status !== 'Confirmed') continue;
      const still = d.key === 'featureList' ? v.items.some((it) => it.category === 'feature' && it.label === 'Confirmed') : v.items.some((it) => it.decisionKey === d.key && it.label === 'Confirmed');
      if (!still) {
        reopenDecision(v.decisions, v.items, d.key);
      }
    }
    v.manualEdits = normalizeManualEdits(v.manualEdits);
  }
  chain.acknowledgedScopeIds = normalizeAcknowledgedScopeIds(chain.acknowledgedScopeIds);
  chain.conflictResolutions = normalizeConflictResolutions(chain.conflictResolutions);
  return { chain, dropped };
}
