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

export function latestVersion(chain) {
  return chain?.versions?.[chain.versions.length - 1] || null;
}

export function createChain(requestText, analysis, now = new Date()) {
  const createdAt = now.toISOString();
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
        applied: [],
      },
    ],
  };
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
export function applyReply(chain, { replyText, match, accepted = new Set(), choices = {}, label = '', now = new Date() }) {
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

  const version = {
    number: n,
    label: String(label || '').trim().slice(0, 60) || `Client reply ${n - 1}`,
    createdAt: now.toISOString(),
    replyText: text,
    replyKey: replyKey(text),
    items,
    decisions,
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
  return buildBriefOutputs(version.items, version.decisions);
}

function decisionSnapshot(version, key) {
  const dec = version.decisions.find((d) => d.key === key);
  const open = !dec || dec.status !== 'Confirmed';
  let quotes;
  if (open) quotes = version.items.filter((it) => it.label === 'Unclear' && it.decisionKey === key && it.quote).map((it) => it.quote);
  else if (key === 'featureList') quotes = version.items.filter((it) => it.label === 'Confirmed' && it.category === 'feature').map((it) => it.quote);
  else quotes = [dec.quote];
  return { status: open ? (quotes.length ? 'Unclear' : 'Missing') : 'Confirmed', value: open ? '' : quotes.join(', '), quotes };
}

/** Compares two versions decision by decision, plus new scope added in between. */
export function diffVersions(a, b) {
  const rows = FIXED_DECISIONS.map((def) => {
    const from = decisionSnapshot(a, def.key);
    const to = decisionSnapshot(b, def.key);
    let category = 'unchanged';
    if (from.status !== 'Confirmed' && to.status === 'Confirmed') category = 'resolved';
    else if (from.status === 'Confirmed' && to.status !== 'Confirmed') category = 'reopened';
    else if (from.status !== 'Confirmed' && to.status !== 'Confirmed') category = 'open';
    else if (from.value.toLowerCase() !== to.value.toLowerCase()) category = 'changed';
    return { key: def.key, title: def.title, category, from, to };
  });
  const aIds = new Set(a.items.map((it) => it.id));
  const bIds = new Set(b.items.map((it) => it.id));
  const newScope = b.items.filter((it) => it.newScope && !aIds.has(it.id));
  const removedScope = a.items.filter((it) => it.newScope && !bIds.has(it.id));
  const count = (c) => rows.filter((r) => r.category === c).length;
  return { a: a.number, b: b.number, rows, newScope, removedScope, counts: { resolved: count('resolved'), changed: count('changed'), reopened: count('reopened'), open: count('open'), newScope: newScope.length } };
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
  }
  return { chain, dropped };
}
