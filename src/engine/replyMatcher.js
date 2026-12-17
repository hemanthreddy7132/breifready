/**
 * Client reply matcher (Stage 2).
 *
 * Finds answers in the client's REPLY for decisions that are still open in the current version,
 * values that contradict something already Confirmed, and new scope. Every proposal quotes an exact
 * substring of the reply and is re-checked with the grounding validator against the reply text;
 * anything that fails is returned under `unverified` and can never be applied.
 *
 * Nothing here changes a version: proposals only become part of a new version when the user
 * accepts them (see versions.js).
 */
import { analyzeRequest } from './extractor.js';
import { checkMatchContext } from './contextGuard.js';
import { isExactGroundedQuote, recoverOriginalCasing } from './validator.js';
import { MAX_RECOMMENDED_CHARS, normalizeInputText } from './sanitize.js';
import { FIXED_DECISIONS } from '../data/decisionList.js';
import { VAGUE_TERMS } from '../data/vagueWords.js';

const hasVagueWord = (s) => VAGUE_TERMS.some((rule) => new RegExp(rule.pattern.source, rule.pattern.flags.replace('g', '')).test(s));

export const MAX_REPLY_CHARS = MAX_RECOMMENDED_CHARS;

const DECISION_BY_KEY = new Map(FIXED_DECISIONS.map((d) => [d.key, d]));

/** "Budget: 5000 dollars" style labels the client may use when answering. */
export const LABEL_HINTS = [
  ['deliverable', /^(?:deliverable|product|project(?:\s+type)?)$/i],
  ['platform', /^(?:platforms?|tech(?:nology)?(?:\s+stack)?|stack)$/i],
  ['pageCount', /^(?:pages?|screens?|page\s+count|number\s+of\s+(?:pages|screens)|pages?\s*\/\s*screens?)$/i],
  ['featureList', /^(?:features?|feature\s+list|functionality)$/i],
  ['deadline', /^(?:deadline|timeline|launch(?:\s+date)?|due(?:\s+date)?|delivery(?:\s+date)?)$/i],
  ['budget', /^(?:budget|price|cost|fee)$/i],
  ['contentSupply', /^(?:content(?:\s+supply)?|copy|images|photos|text\s+and\s+images)$/i],
  ['designStyle', /^(?:design(?:\s+style)?|style|look(?:\s+and\s+feel)?|branding)$/i],
  ['hostingDomain', /^(?:hosting|domain|hosting\s*(?:and|&)\s*domain)$/i],
  ['usersRoles', /^(?:users?|roles?|users?\s*(?:and|&)\s*roles?|user\s+roles?|accounts?)$/i],
  ['definitionOfDone', /^(?:definition\s+of\s+done|acceptance(?:\s+criteria)?|done)$/i],
  ['revisions', /^(?:revisions?|revision\s+rounds?|rounds?\s+of\s+revisions?)$/i],
];

const UNINFORMATIVE = /^(?:yes|yeah|yep|no|nope|ok|okay|sure|same|fine|good|n\/?a|none|-+|\.+|see above)[.!]*$/i;

const norm = (s) =>
  String(s || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

/** Two values are the same answer when one normalised value contains the other. */
export function sameValue(a, b) {
  const x = norm(a);
  const y = norm(b);
  if (!x || !y) return false;
  return x === y || x.includes(y) || y.includes(x);
}

const shortHash = (s) => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
};

const proposalId = (kind, key, quotes) => `${kind}-${key || 'x'}-${shortHash(quotes.join('|').toLowerCase())}`;

function decisionValue(decision, items) {
  if (!decision) return '';
  if (decision.key === 'featureList') {
    const feats = items.filter((it) => it.label === 'Confirmed' && it.category === 'feature' && it.quote).map((it) => it.quote);
    if (decision.status === 'Confirmed' && feats.length) return feats.join(', ');
  }
  return decision.status === 'Confirmed' ? decision.quote || '' : '';
}

function openQuotesFor(key, items) {
  return items.filter((it) => it.label === 'Unclear' && it.decisionKey === key && it.quote).map((it) => it.quote);
}

/** Lines of the reply with their offsets, so a hint answer can be quoted exactly. */
function linesWithOffsets(text) {
  const out = [];
  let offset = 0;
  for (const line of text.split('\n')) {
    out.push({ line, offset });
    offset += line.length + 1;
  }
  return out;
}

/**
 * Terse answers matched by position ("2. July 1") or label ("Budget: 5000 dollars").
 * Returns [{ key, quote, start, end, matchedBy, questionNumber? }].
 */
function hintAnswers(text, openQuestions) {
  const found = [];
  for (const { line, offset } of linesWithOffsets(text)) {
    const numbered = line.match(/^(\s*(?:Q\s*)?(\d{1,2})\s*[.):-]\s+)(.+?)\s*$/i);
    if (numbered) {
      const q = openQuestions[Number(numbered[2]) - 1];
      if (q?.decisionKey) {
        const start = offset + numbered[1].length;
        found.push({ key: q.decisionKey, quote: numbered[3], start, end: start + numbered[3].length, matchedBy: 'question-hint', questionNumber: Number(numbered[2]) });
      }
      continue;
    }
    const labelled = line.match(/^(\s*(?:[-*•]\s*)?([A-Za-z][A-Za-z &/]{1,30}?)\s*[:–-]\s+)(.+?)\s*$/);
    if (labelled) {
      const hit = LABEL_HINTS.find(([, re]) => re.test(labelled[2].trim()));
      if (hit) {
        const start = offset + labelled[1].length;
        found.push({ key: hit[0], quote: labelled[3], start, end: start + labelled[3].length, matchedBy: 'label-hint' });
      }
    }
  }
  return found.filter((h) => h.quote.trim().length >= 2 && !UNINFORMATIVE.test(h.quote.trim()));
}

/**
 * Matches a client reply against the current version.
 *
 * @param {object}   args
 * @param {object}   args.version        { items, decisions } of the current version
 * @param {string}   args.replyText      the client's reply (untrusted)
 * @param {object[]} [args.openQuestions] current open questions, in the order they were sent
 * @param {object[]} [args.aiProposals]  optional AI items { decisionKey, label, quote, title }
 * @param {string[]} [args.sourceTexts]  when the reply was built from questionnaire answers: every
 *                                       quote must ALSO be inside one of these answers (so a label
 *                                       BriefReady added, such as "Budget:", can never be quoted)
 */
export function matchReply({ version, replyText, openQuestions = [], aiProposals = [], sourceTexts = null }) {
  const text = normalizeInputText(replyText);
  const empty = { updates: [], changes: [], newScope: [], unverified: [] };
  if (!text.trim()) return { status: 'empty', ...empty, nothingMatched: true };
  if (text.length > MAX_REPLY_CHARS) return { status: 'too-long', length: text.length, ...empty, nothingMatched: true };

  const items = version.items || [];
  const current = new Map((version.decisions || []).map((d) => [d.key, d]));
  const sources = Array.isArray(sourceTexts) ? sourceTexts.filter((t) => typeof t === 'string' && t.trim()) : null;
  const inSources = (q) => !sources || sources.some((src) => isExactGroundedQuote(src, q));
  // With imported answers, the extractor reads only the client's answers: everything else (the labels
  // BriefReady added) becomes spaces, so offsets and quotes still point into the real reply text.
  const reply = analyzeRequest(sources ? maskOutsideSources(text, sources) : text);
  const replyDecision = new Map(reply.decisions.map((d) => [d.key, d]));

  const updates = [];
  const changes = [];
  const newScope = [];
  const unverified = [];
  const handled = new Set();

  const currentFeatures = items.filter((it) => it.label === 'Confirmed' && it.category === 'feature' && it.quote);
  const replyFeatures = reply.items.filter((it) => it.label === 'Confirmed' && it.category === 'feature' && it.quote);
  const featureIsKnown = (q) => currentFeatures.some((f) => sameValue(f.quote, q));

  for (const def of FIXED_DECISIONS) {
    const key = def.key;
    const cur = current.get(key) || { ...def, status: 'Missing', quote: '' };
    const curOpen = cur.status !== 'Confirmed';
    const rd = replyDecision.get(key);
    const fromValue = decisionValue(cur, items);
    const base = { decisionKey: key, title: def.title, fromStatus: curOpen ? (openQuotesFor(key, items).length ? 'Unclear' : 'Missing') : 'Confirmed', fromValue, fromQuotes: curOpen ? openQuotesFor(key, items) : [fromValue].filter(Boolean) };

    if (key === 'featureList') {
      const novel = replyFeatures.filter((f) => !featureIsKnown(f.quote)).map((f) => f.quote);
      if (curOpen && novel.length) {
        const quotes = [...new Set(novel)];
        const settled = rd.status === 'Confirmed';
        updates.push({
          ...base,
          id: proposalId('update', key, quotes),
          kind: 'update',
          toStatus: settled ? 'Confirmed' : 'Unclear',
          quotes,
          value: quotes.join(', '),
          matchedBy: 'extractor',
          note: settled ? 'The reply lists the features.' : 'The reply names some features but leaves the list open-ended.',
        });
        handled.add(key);
      } else if (!curOpen) {
        // Feature list already settled: anything new is new scope.
        for (const q of [...new Set(novel)]) {
          if (newScope.some((n) => sameValue(n.value, q))) continue;
          newScope.push({ id: proposalId('scope', 'feature', [q]), kind: 'newScope', category: 'feature', decisionKey: 'featureList', title: `Feature: ${q}`, quotes: [q], value: q, toStatus: 'Confirmed', matchedBy: 'extractor' });
        }
        // "We no longer need X" for a confirmed feature.
        for (const rej of reply.guardRejections.filter((r) => r.key === 'featureList' && r.reason === 'negated')) {
          const feature = currentFeatures.find((f) => sameValue(f.quote, rej.match));
          if (!feature) continue;
          changes.push({
            ...base,
            id: proposalId('change', `remove-${norm(feature.quote)}`, [rej.quote]),
            kind: 'change',
            change: 'remove',
            fromValue: feature.quote,
            fromQuotes: [feature.quote],
            toStatus: 'Removed',
            quotes: [rej.quote],
            value: `remove "${feature.quote}"`,
            featureQuote: feature.quote,
            matchedBy: 'extractor',
          });
        }
        handled.add(key);
      }
      continue;
    }

    if (rd?.status === 'Confirmed' && rd.quote) {
      if (curOpen) {
        updates.push({ ...base, id: proposalId('update', key, [rd.quote]), kind: 'update', toStatus: 'Confirmed', quotes: [rd.quote], value: rd.quote, matchedBy: 'extractor' });
      } else if (!sameValue(fromValue, rd.quote)) {
        changes.push({ ...base, id: proposalId('change', key, [rd.quote]), kind: 'change', change: 'value', toStatus: 'Confirmed', quotes: [rd.quote], value: rd.quote, matchedBy: 'extractor' });
      }
      handled.add(key);
      continue;
    }

    // Reply mentions the decision but hedges, asks, or uses only vague words.
    const replyUnclear = reply.items.filter((it) => it.label === 'Unclear' && it.decisionKey === key && it.quote);
    const hedgedOrAsked = replyUnclear.filter((it) => it.category === 'hedged' || it.category === 'question');
    if (curOpen && replyUnclear.length) {
      const quotes = [...new Set(replyUnclear.map((it) => it.quote))].filter((q) => !base.fromQuotes.some((f) => sameValue(f, q)));
      if (quotes.length) {
        updates.push({ ...base, id: proposalId('update', key, quotes), kind: 'update', toStatus: 'Unclear', quotes, value: quotes.join(', '), matchedBy: 'extractor', note: 'The client answered but did not settle it (hedged, asked or vague).' });
        handled.add(key);
      }
    } else if (!curOpen && hedgedOrAsked.length) {
      const quotes = [...new Set(hedgedOrAsked.map((it) => it.quote))];
      changes.push({ ...base, id: proposalId('change', key, quotes), kind: 'change', change: 'unsettle', toStatus: 'Unclear', quotes, value: quotes.join(', '), matchedBy: 'extractor', note: 'The reply hedges or questions a value that was confirmed.' });
      handled.add(key);
    }
  }

  // Terse answers matched by question number or label, for decisions the extractor did not settle.
  for (const hint of hintAnswers(text, openQuestions)) {
    if (handled.has(hint.key)) continue;
    // A line already used as an answer for another decision is not reused.
    if ([...updates, ...changes, ...newScope].some((p) => p.quotes.some((q) => sameValue(q, hint.quote)))) continue;
    const def = DECISION_BY_KEY.get(hint.key);
    const cur = current.get(hint.key);
    if (!def || (cur && cur.status === 'Confirmed')) continue;
    const verdict = checkMatchContext(text, hint.start, hint.end, hint.key);
    if (!verdict.ok && verdict.reason === 'negated' && hint.key !== 'usersRoles' && hint.key !== 'revisions') continue;
    const quote = text.slice(hint.start, hint.end);
    // Hedged, asked or vague answers stay Unclear, exactly as in the request.
    const settled = verdict.ok && !hasVagueWord(quote);
    updates.push({
      decisionKey: hint.key,
      title: def.title,
      fromStatus: openQuotesFor(hint.key, items).length ? 'Unclear' : 'Missing',
      fromValue: '',
      fromQuotes: openQuotesFor(hint.key, items),
      id: proposalId('update', hint.key, [quote]),
      kind: 'update',
      toStatus: settled ? 'Confirmed' : 'Unclear',
      quotes: [quote],
      value: quote,
      matchedBy: hint.matchedBy,
      note:
        hint.matchedBy === 'question-hint'
          ? `Answer number ${hint.questionNumber}, matched to the question in that position. Check it reads as an answer.`
          : `Labelled "${def.title}" by the client.`,
    });
    handled.add(hint.key);
  }

  // Requirements in the reply that were not in the request (constraints, responsibilities).
  const knownQuotes = items.filter((it) => it.quote).map((it) => it.quote);
  for (const it of reply.items) {
    if (it.label !== 'Confirmed' || (it.category !== 'constraint' && it.category !== 'responsibility')) continue;
    if (knownQuotes.some((q) => sameValue(q, it.quote))) continue;
    if ([...updates, ...changes, ...newScope].some((p) => p.quotes.some((q) => sameValue(q, it.quote)))) continue;
    newScope.push({ id: proposalId('scope', it.category, [it.quote]), kind: 'newScope', category: it.category, decisionKey: null, title: `${it.category === 'constraint' ? 'Constraint' : 'Responsibility'}: ${it.quote}`, quotes: [it.quote], value: it.quote, toStatus: 'Confirmed', matchedBy: 'extractor' });
  }

  // Optional AI proposals: only for decisions still unanswered, and only if the quote is in the reply.
  for (const p of aiProposals || []) {
    const quote = typeof p?.quote === 'string' ? p.quote : '';
    const key = p?.decisionKey;
    if (!isExactGroundedQuote(text, quote) || !inSources(quote)) {
      unverified.push({ id: proposalId('unverified', key, [quote || String(p?.title || '')]), source: 'ai', decisionKey: key || null, title: String(p?.title || 'AI proposal'), quote, reason: 'The quote is not in the reply text.' });
      continue;
    }
    if (!key || !DECISION_BY_KEY.has(key) || handled.has(key) || current.get(key)?.status === 'Confirmed') continue;
    if (p.label !== 'Confirmed' && p.label !== 'Unclear') continue;
    const def = DECISION_BY_KEY.get(key);
    updates.push({ decisionKey: key, title: def.title, fromStatus: 'Missing', fromValue: '', fromQuotes: [], id: proposalId('update', key, [quote]), kind: 'update', toStatus: p.label, quotes: [quote], value: quote, matchedBy: 'ai', note: 'Proposed by AI; quote verified against the reply.' });
    handled.add(key);
  }

  // Final grounding check against the REPLY text. Anything that fails is never applicable.
  const verify = (list) =>
    list.filter((p) => {
      const inReply = p.quotes.length > 0 && p.quotes.every((q) => isExactGroundedQuote(text, q));
      const ok = inReply && p.quotes.every(inSources);
      if (!ok) {
        unverified.push({
          id: `unverified-${p.id}`,
          source: p.matchedBy,
          decisionKey: p.decisionKey,
          title: p.title,
          quote: p.quotes.join(' | '),
          reason: inReply ? "The quote is not inside one of the client's answers." : 'The quote is not in the reply text.',
        });
        return false;
      }
      p.quotes = p.quotes.map((q) => recoverOriginalCasing(text, q));
      p.verified = true;
      return true;
    });

  const result = {
    status: 'ok',
    updates: verify(updates),
    changes: verify(changes),
    newScope: verify(newScope),
    unverified,
  };
  result.nothingMatched = !result.updates.length && !result.changes.length && !result.newScope.length;
  return result;
}

/** Replaces every character not inside an occurrence of one of `sources` with a space (newlines kept). */
export function maskOutsideSources(text, sources) {
  const keep = new Uint8Array(text.length);
  for (const src of sources) {
    for (let at = text.indexOf(src); at !== -1; at = text.indexOf(src, at + 1)) keep.fill(1, at, at + src.length);
  }
  let out = '';
  for (let i = 0; i < text.length; i += 1) out += keep[i] || text[i] === '\n' ? text[i] : ' ';
  return out;
}

/** Normalised reply text used to detect the same reply pasted twice. */
export function replyKey(replyText) {
  return normalizeInputText(replyText).toLowerCase().replace(/\s+/g, ' ').trim();
}
