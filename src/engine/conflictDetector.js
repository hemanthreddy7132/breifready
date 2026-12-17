/**
 * Conflict Detection engine (Round 3 — Feature 2).
 *
 * Detects contradictory client requirements within a single request and/or across
 * a baseline request and a follow-up reply:
 *   - Conflicting budgets
 *   - Conflicting timelines / deadlines
 *   - Conflicting quantities (pages/screens, revisions)
 *   - Conflicting platforms / stacks
 *   - Conflicting auth/user-role statements (e.g. "no login" vs "admin dashboard")
 *   - Affirmative vs negated features/deliverables
 *
 * Hard rule: NEVER automatically assume which statement is correct. Every conflict
 * presents both exact verbatim quotes, explains why they may conflict, and lets
 * the user resolve or flag it for the client.
 */
import { isExactGroundedQuote, recoverOriginalCasing } from './validator.js';
import { normalizeInputText } from './sanitize.js';

function shortHash(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

function makeConflictId(type, quoteA, quoteB) {
  const pair = [quoteA.toLowerCase(), quoteB.toLowerCase()].sort().join('|');
  return `cf-${type}-${shortHash(pair)}`;
}

function collectMatches(text, regex) {
  const out = [];
  const flags = regex.flags.includes('g') ? regex.flags : `${regex.flags}g`;
  const re = new RegExp(regex.source, flags);
  let m;
  while ((m = re.exec(text)) !== null) {
    const raw = m[0].trim();
    if (!raw) continue;
    const recovered = recoverOriginalCasing(text, raw);
    if (isExactGroundedQuote(text, recovered)) {
      out.push({ quote: recovered, index: m.index, end: m.index + m[0].length });
    }
    if (m.index === re.lastIndex) re.lastIndex += 1;
  }
  return out;
}

function parseNumericAmount(str) {
  const s = String(str || '').toLowerCase().replace(/,/g, '');
  const m = s.match(/(\d+(?:\.\d+)?)\s*(k)?/);
  if (!m) return null;
  let n = Number(m[1]);
  if (!Number.isFinite(n)) return null;
  if (m[2] === 'k') n *= 1000;
  return n;
}

const BUDGET_RE =
  /(?:[$€£₹]\s*\d[\d,]*(?:\.\d+)?\s*k?|\b\d[\d,]*(?:\.\d+)?\s*k?\s*(?:USD|EUR|GBP|INR|dollars?|euros?|pounds?|rupees?)\b|\b(?:Rs\.?|INR|USD|EUR|GBP)\s*\d[\d,]*(?:\.\d+)?\s*k?\b)/gi;

const DATE_RE =
  /\b(?:(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+\d{1,2}(?:st|nd|rd|th)?(?:,?\s*\d{4})?|\d{4}-\d{2}-\d{2}|\d{1,2}\/\d{1,2}\/\d{2,4}|in\s+\d+\s+(?:days?|weeks?|months?)|within\s+\d+\s+(?:days?|weeks?|months?))\b/gi;

const PAGE_COUNT_RE = /\b(\d+)\s+(?:pages?|screens?|views?|templates?)\b/gi;

const REVISION_RE =
  /\b(?:\d+\s+(?:rounds?\s+of\s+)?revisions?|unlimited\s+revisions?|no\s+revisions?)\b/gi;

const COMPETING_PLATFORMS = [
  { group: 'cms-store', label: 'Shopify', re: /\bShopify\b/gi },
  { group: 'cms-store', label: 'WordPress', re: /\bWordPress\b/gi },
  { group: 'cms-store', label: 'Webflow', re: /\bWebflow\b/gi },
  { group: 'cms-store', label: 'Wix', re: /\bWix\b/gi },
  { group: 'cms-store', label: 'Squarespace', re: /\bSquarespace\b/gi },
];

const NO_AUTH_RE = /\b(?:no\s+logins?|no\s+accounts?|no\s+authentication|public\s+(?:users?\s+)?only|no\s+user\s+accounts?)\b/gi;
const NEEDS_AUTH_RE = /\b(?:admin\s+(?:panel|dashboard|portal|login)|customer\s+accounts?|user\s+(?:accounts?|login|roles?)|member\s+login|role-based\s+access)\b/gi;

const FEATURE_TOKENS = [
  'checkout',
  'shopping cart',
  'cart',
  'blog',
  'booking',
  'calendar',
  'payments',
  'stripe',
  'search',
  'wishlist',
  'chat',
  'analytics',
  'subscriptions',
  'mobile app',
  'dark mode',
  'notifications',
];

function escapeRegex(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Detects contradictory statements within `requestText` (and optionally `replyText`).
 * Returns an array of structured conflict objects, each quoting exact substrings.
 */
export function detectConflicts({ requestText = '', replyText = '' } = {}) {
  const reqClean = normalizeInputText(requestText);
  const repClean = normalizeInputText(replyText);
  const combinedSources = [];
  if (reqClean.trim()) combinedSources.push({ text: reqClean, source: 'Original request' });
  if (repClean.trim()) combinedSources.push({ text: repClean, source: 'Client reply' });

  if (combinedSources.length === 0) return [];

  const conflicts = [];
  const seen = new Set();

  const addConflict = (c) => {
    if (!c || seen.has(c.id)) return;
    seen.add(c.id);
    conflicts.push(c);
  };

  // Helper to collect matches across sources with source tags
  const gather = (re) => {
    const all = [];
    for (const src of combinedSources) {
      for (const m of collectMatches(src.text, re)) {
        all.push({ ...m, source: src.source });
      }
    }
    return all;
  };

  // 1. Conflicting budgets (skip ranges like "$3,000 - $5,000" or "$3,000 to $5,000")
  const budgets = gather(BUDGET_RE);
  if (budgets.length >= 2) {
    const first = budgets[0];
    const firstAmt = parseNumericAmount(first.quote);
    for (let i = 1; i < budgets.length; i += 1) {
      const other = budgets[i];
      const otherAmt = parseNumericAmount(other.quote);
      if (firstAmt === null || otherAmt === null || firstAmt === otherAmt) continue;
      // If same source and separated only by "-" / "–" / "to", it's a range, not a contradiction
      if (first.source === other.source) {
        const between = reqClean.slice(first.end, other.index).trim();
        if (/^(?:[-–—]|to|or)$/i.test(between)) continue;
      }
      addConflict({
        id: makeConflictId('budget', first.quote, other.quote),
        type: 'budget',
        decisionKey: 'budget',
        title: 'Conflicting budget figures',
        statementA: { quote: first.quote, source: first.source },
        statementB: { quote: other.quote, source: other.source },
        explanation: `Two different budget amounts (“${first.quote}” and “${other.quote}”) appear in the client's wording.`,
        clarifyingQuestion: `You mentioned both "${first.quote}" and "${other.quote}" — which budget ceiling should we plan around?`,
      });
      break;
    }
  }

  // 2. Conflicting deadlines / timelines
  const dates = gather(DATE_RE);
  if (dates.length >= 2) {
    const first = dates[0];
    for (let i = 1; i < dates.length; i += 1) {
      const other = dates[i];
      if (first.quote.toLowerCase() === other.quote.toLowerCase()) continue;
      addConflict({
        id: makeConflictId('timeline', first.quote, other.quote),
        type: 'timeline',
        decisionKey: 'deadline',
        title: 'Conflicting timeline or deadline',
        statementA: { quote: first.quote, source: first.source },
        statementB: { quote: other.quote, source: other.source },
        explanation: `Two different dates or timeframes (“${first.quote}” and “${other.quote}”) are mentioned.`,
        clarifyingQuestion: `Should we target "${first.quote}" or "${other.quote}" as the final delivery deadline?`,
      });
      break;
    }
  }

  // 3. Conflicting page/screen quantities
  const pageCounts = gather(PAGE_COUNT_RE);
  if (pageCounts.length >= 2) {
    const first = pageCounts[0];
    const firstNum = parseNumericAmount(first.quote);
    for (let i = 1; i < pageCounts.length; i += 1) {
      const other = pageCounts[i];
      const otherNum = parseNumericAmount(other.quote);
      if (firstNum === null || otherNum === null || firstNum === otherNum) continue;
      if (first.source === other.source) {
        const between = reqClean.slice(first.end, other.index).trim();
        if (/^(?:[-–—]|to|or)$/i.test(between)) continue;
      }
      addConflict({
        id: makeConflictId('quantity', first.quote, other.quote),
        type: 'quantity',
        decisionKey: 'pageCount',
        title: 'Conflicting page or screen count',
        statementA: { quote: first.quote, source: first.source },
        statementB: { quote: other.quote, source: other.source },
        explanation: `Two different counts (“${first.quote}” and “${other.quote}”) are stated.`,
        clarifyingQuestion: `Should the initial scope cover "${first.quote}" or "${other.quote}"?`,
      });
      break;
    }
  }

  // 4. Conflicting revision counts
  const revisions = gather(REVISION_RE);
  if (revisions.length >= 2) {
    const first = revisions[0];
    for (let i = 1; i < revisions.length; i += 1) {
      const other = revisions[i];
      if (first.quote.toLowerCase() === other.quote.toLowerCase()) continue;
      addConflict({
        id: makeConflictId('quantity', first.quote, other.quote),
        type: 'quantity',
        decisionKey: 'revisions',
        title: 'Conflicting revision terms',
        statementA: { quote: first.quote, source: first.source },
        statementB: { quote: other.quote, source: other.source },
        explanation: `Two different revision expectations (“${first.quote}” vs “${other.quote}”) appear.`,
        clarifyingQuestion: `Please confirm the revision allowance: "${first.quote}" or "${other.quote}"?`,
      });
      break;
    }
  }

  // 5. Competing platforms/CMS stacks (ignore when explicitly phrased as migration "from X to Y" or "instead of X")
  const foundPlatforms = [];
  for (const p of COMPETING_PLATFORMS) {
    const ms = gather(p.re);
    if (ms.length) foundPlatforms.push({ ...ms[0], label: p.label });
  }
  if (foundPlatforms.length >= 2) {
    const a = foundPlatforms[0];
    const b = foundPlatforms[1];
    const isMigration =
      a.source === b.source &&
      /\b(?:migrat(?:e|ing)\s+from|move\s+from|switch(?:ing)?\s+from|replace|instead\s+of|leaving|off)\b/i.test(
        reqClean.slice(Math.max(0, Math.min(a.index, b.index) - 25), Math.max(a.end, b.end) + 20)
      );
    if (!isMigration) {
      addConflict({
        id: makeConflictId('platform', a.quote, b.quote),
        type: 'platform',
        decisionKey: 'platform',
        title: 'Competing platforms mentioned',
        statementA: { quote: a.quote, source: a.source },
        statementB: { quote: b.quote, source: b.source },
        explanation: `Both “${a.quote}” and “${b.quote}” are named as website/store platforms.`,
        clarifyingQuestion: `Should this be built on ${a.quote} or ${b.quote}?`,
      });
    }
  }

  // 6. Conflicting auth / user roles ("no login" vs "admin panel / customer accounts")
  const noAuth = gather(NO_AUTH_RE);
  const needsAuth = gather(NEEDS_AUTH_RE);
  if (noAuth.length && needsAuth.length) {
    const a = noAuth[0];
    const b = needsAuth[0];
    addConflict({
      id: makeConflictId('roles', a.quote, b.quote),
      type: 'roles',
      decisionKey: 'usersRoles',
      title: 'Conflicting user access / login requirements',
      statementA: { quote: a.quote, source: a.source },
      statementB: { quote: b.quote, source: b.source },
      explanation: `One statement says “${a.quote}”, while another mentions “${b.quote}”.`,
      clarifyingQuestion: `You mentioned both "${a.quote}" and "${b.quote}" — should any users or admins have login access?`,
    });
  }

  // 7. Affirmative vs Negated feature/deliverable
  for (const token of FEATURE_TOKENS) {
    const esc = escapeRegex(token);
    const negRe = new RegExp(
      `\\b(?:no|not|don'?t\\s+need|do\\s+not\\s+need|without|skip|drop|remove)\\s+(?:a\\s+|an\\s+|any\\s+|the\\s+)?${esc}\\b`,
      'gi'
    );
    const posRe = new RegExp(
      `\\b(?:with|include|including|need|want|add|build|has|have|support)\\s+(?:a\\s+|an\\s+|the\\s+)?${esc}\\b`,
      'gi'
    );
    const negMatches = gather(negRe);
    const posMatches = gather(posRe);
    if (negMatches.length && posMatches.length) {
      const a = posMatches[0];
      const b = negMatches[0];
      addConflict({
        id: makeConflictId('feature', a.quote, b.quote),
        type: 'feature',
        decisionKey: 'featureList',
        title: `Conflicting requirement for "${token}"`,
        statementA: { quote: a.quote, source: a.source },
        statementB: { quote: b.quote, source: b.source },
        explanation: `The wording both requests (“${a.quote}”) and excludes (“${b.quote}”) ${token}.`,
        clarifyingQuestion: `Should ${token} be included ("${a.quote}") or excluded ("${b.quote}")?`,
      });
    }
  }

  return conflicts;
}
