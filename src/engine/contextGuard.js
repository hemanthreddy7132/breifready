import { findQuoteMatches } from './validator.js';

/**
 * Context guard: decides whether a pattern match in the client's text is actually SETTLED.
 * A match is rejected when, within its own clause, it is
 *  - hedged   ("maybe 5 screens", "around $800", "Hosting will likely be on Netlify"),
 *  - negated  ("We do not need a shopping cart", "We aren't using Shopify anymore"),
 *  - asked    (the sentence ends with "?": "Do you provide hosting?").
 * Rules live in benchmark/LABELLING.md (general rules 2–4).
 */

// Hedge words that make a value tentative wherever they sit in the clause.
const HEDGE_WORDS =
  /\b(?:maybe|possibly|perhaps|probably|likely|hopefully|ideally|tentative(?:ly)?|aiming\s+for|thinking\s+of|not\s+sure|unsure|might|no\s+idea|don'?t\s+know|haven'?t\s+decided|undecided|TBD|to\s+be\s+decided|could\s+slip|or\s+so)\b/i;

// Approximators only count when they sit right before the number they soften ("around 8-10 pages").
const APPROX_BEFORE = /\b(?:about|around|roughly|approx(?:\.|imately)?)\s*(?:[$€£₹]|USD|EUR|GBP|INR|Rs\.?)?\s*[\d.,\s\-–]*$/i;

// Phrases that contain "no"/"not" but set a limit rather than negate ("no later than", "not more than").
const LIMIT_PHRASES = /\b(?:no|not)\s+(?:later|more|less|fewer)\s+than\b|\bnot\s+(?:exceed|to\s+exceed)\b/gi;

const NEGATION_WORDS =
  /\b(?:no|not|never|without|neither|nor|don'?t|doesn'?t|didn'?t|won'?t|aren'?t|isn'?t|wasn'?t|shouldn'?t|cannot|can'?t)\b/i;

// Clause boundaries for scope: sentence ends, commas, semicolons, dashes, and contrast words.
const BOUNDARY = /[.!?;,\n—–]|\b(?:but|however|instead|although|though|whereas)\b|\band\s+(?:we|i|you|they|our)\b/gi;

// Decisions where a negation DEFINES the answer ("No login needed" = public only; "no revisions").
const NEGATION_EXEMPT = new Set(['usersRoles', 'revisions']);
// Decisions where a question still names what the client wants ("Is $500 enough for a small website?").
const QUESTION_EXEMPT = new Set(['deliverable', 'featureList']);

function isRealSentenceDot(text, i) {
  if (text[i] !== '.') return true;
  const next = text[i + 1];
  return next === undefined || /\s/.test(next);
}

/** Start of the scope (sub-clause) that contains position `pos`. */
function scopeStart(text, pos) {
  let start = 0;
  BOUNDARY.lastIndex = 0;
  let m;
  while ((m = BOUNDARY.exec(text)) !== null) {
    if (m.index >= pos) break;
    if (m[0] === '.' && !isRealSentenceDot(text, m.index)) continue;
    // Do not split a number like "3,000" or "8-10" on its comma/dash.
    if ((m[0] === ',' || m[0] === '–') && /\d/.test(text[m.index - 1] || '') && /\d/.test(text[m.index + 1] || '')) continue;
    start = m.index + m[0].length;
  }
  return start;
}

/** End of the scope that contains position `pos`. */
function scopeEnd(text, pos) {
  BOUNDARY.lastIndex = pos;
  let m;
  while ((m = BOUNDARY.exec(text)) !== null) {
    if (m[0] === '.' && !isRealSentenceDot(text, m.index)) continue;
    if ((m[0] === ',' || m[0] === '–') && /\d/.test(text[m.index - 1] || '') && /\d/.test(text[m.index + 1] || '')) continue;
    return m.index;
  }
  return text.length;
}

/** True when the sentence holding the match ends with "?". */
function inQuestion(text, end) {
  for (let i = end; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === '?') return true;
    if (ch === '!' || ch === '\n') return false;
    if (ch === '.' && isRealSentenceDot(text, i)) return false;
  }
  return false;
}

/**
 * Checks a match at [start, end) for decision `decisionKey`.
 * Returns { ok: true } or { ok: false, reason: 'hedged'|'negated'|'question', cueStart }.
 */
export function checkMatchContext(text, start, end, decisionKey) {
  const sStart = scopeStart(text, start);
  const sEnd = Math.max(end, scopeEnd(text, end));
  const before = text.slice(sStart, start);
  const inside = text.slice(start, end);
  const after = text.slice(end, sEnd);

  const hedgeBefore = before.match(HEDGE_WORDS);
  if (hedgeBefore) return { ok: false, reason: 'hedged', cueStart: sStart + hedgeBefore.index };
  // Approximators ("around", "about", "approx.") hedge every value, budgets included
  // (LABELLING.md general rule 2; DECISIONS.md section 8).
  const approx = before.match(APPROX_BEFORE);
  if (approx && approx[0].trim()) return { ok: false, reason: 'hedged', cueStart: sStart + approx.index };
  if (HEDGE_WORDS.test(inside) || HEDGE_WORDS.test(after)) return { ok: false, reason: 'hedged', cueStart: start };

  if (!NEGATION_EXEMPT.has(decisionKey)) {
    const scoped = `${before}${inside}`.replace(LIMIT_PHRASES, (m) => ' '.repeat(m.length));
    const neg = scoped.match(NEGATION_WORDS);
    if (neg) return { ok: false, reason: 'negated', cueStart: sStart + neg.index };
  }

  if (!QUESTION_EXEMPT.has(decisionKey) && (inside.trimEnd().endsWith('?') || inQuestion(text, end))) {
    return { ok: false, reason: 'question', cueStart: start };
  }

  return { ok: true };
}

// Hypothetical / conditional cues that disqualify an AI-proposed Confirmed claim.
const HYPOTHETICAL_PHRASES =
  /\b(?:if\s+(?:we|you|they|it|there|this)|what\s+if|suppose|assuming|hypothetically|in\s+case|should\s+we|could\s+(?:we|you)\s+(?:add|include|build|use|have|support|do)|would\s+(?:we|you)\s+(?:add|include|build|use|have|support|be\s+able|need)|wonder(?:ing)?\s+(?:if|whether)|considering\s+(?:adding|using|building))\b/i;

/**
 * Stricter context validation for AI-proposed "Confirmed" items.
 * Rejects any quote whose every occurrence in `rawText` is negated, hedged,
 * hypothetical/conditional, or inside a question.
 * Returns { ok: true } if at least one occurrence is in a settled affirmative context,
 * or { ok: false, reason } otherwise.
 */
export function validateAiConfirmedContext(rawText, quote, decisionKey = null) {
  const matches = findQuoteMatches(rawText, quote);
  if (matches.length === 0) {
    return { ok: false, reason: 'ungrounded' };
  }

  let firstReason = 'hedged';
  for (const match of matches) {
    const base = checkMatchContext(rawText, match.start, match.end, decisionKey);
    if (!base.ok) {
      firstReason = firstReason || base.reason;
      if (match === matches[0]) firstReason = base.reason;
      continue;
    }

    // For AI Confirmed items, never confirm statements inside questions even if
    // decisionKey is in QUESTION_EXEMPT (deliverable / featureList).
    const inside = rawText.slice(match.start, match.end);
    if (inside.trimEnd().endsWith('?') || inQuestion(rawText, match.end)) {
      if (match === matches[0]) firstReason = 'question';
      continue;
    }

    // Reject hypothetical / conditional clauses for AI Confirmed items.
    const sStart = scopeStart(rawText, match.start);
    const sEnd = Math.max(match.end, scopeEnd(rawText, match.end));
    const clause = rawText.slice(sStart, sEnd);
    if (HYPOTHETICAL_PHRASES.test(clause)) {
      if (match === matches[0]) firstReason = 'hypothetical';
      continue;
    }

    return { ok: true };
  }

  return { ok: false, reason: firstReason };
}
