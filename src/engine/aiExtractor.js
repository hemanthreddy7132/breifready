import { FIXED_DECISIONS } from '../data/decisionList.js';
import { validateItems } from './validator.js';
import { validateAiConfirmedContext } from './contextGuard.js';

const VALID_DECISION_KEYS = new Set(FIXED_DECISIONS.map((d) => d.key));
const VALID_LABELS = new Set(['Confirmed', 'Unclear', 'Missing']);
const VALID_PRIORITIES = new Set(['blocking', 'high', 'medium', 'low']);

/**
 * Validates and normalizes strict JSON proposals from the optional AI layer.
 * Throws if the top-level payload is invalid JSON or lacks a `proposals` array.
 */
export function parseStrictAiProposals(payload) {
  if (!payload || typeof payload !== 'object' || !Array.isArray(payload.proposals)) {
    throw new Error('AI response must be a JSON object with a "proposals" array.');
  }

  const sanitized = [];
  payload.proposals.forEach((raw, idx) => {
    if (!raw || typeof raw !== 'object') return;
    if (typeof raw.title !== 'string' || !raw.title.trim()) return;

    const label = VALID_LABELS.has(raw.label) ? raw.label : 'Unclear';
    const priority = VALID_PRIORITIES.has(String(raw.priority || '').toLowerCase())
      ? String(raw.priority).toLowerCase()
      : 'medium';
    const decisionKey =
      typeof raw.decisionKey === 'string' && VALID_DECISION_KEYS.has(raw.decisionKey)
        ? raw.decisionKey
        : null;

    sanitized.push({
      id: `ai-prop-${idx}-${Math.random().toString(36).slice(2, 7)}`,
      label,
      title: raw.title.trim().slice(0, 140),
      quote: typeof raw.quote === 'string' ? raw.quote.trim() : '',
      note: typeof raw.note === 'string' ? raw.note.trim().slice(0, 300) : 'Proposed by optional AI layer.',
      question: typeof raw.question === 'string' ? raw.question.trim().slice(0, 260) : '',
      priority,
      category: typeof raw.category === 'string' ? raw.category.trim() : 'ai-extra',
      decisionKey,
      source: 'ai',
    });
  });

  return sanitized;
}

/**
 * Runs all AI proposals through the exact same grounding validator and merges
 * non-duplicate findings into the deterministic rule analysis.
 */
export function mergeAiProposals(rawText, ruleAnalysis, rawProposals) {
  const existingQuotesLower = new Set(
    ruleAnalysis.items
      .filter((it) => it.quote)
      .map((it) => it.quote.toLowerCase())
  );

  const confirmedQuotesLower = ruleAnalysis.items
    .filter((it) => it.label === 'Confirmed' && it.quote)
    .map((it) => it.quote.toLowerCase());

  // Deduplicate AI items whose quote matches existing quotes or overlaps an already-Confirmed quote
  const novelProposals = rawProposals.filter((p) => {
    if (!p.quote) return true; // Keep so validator explicitly catches/moves to Missing
    const qLower = p.quote.toLowerCase();
    if (existingQuotesLower.has(qLower)) return false;
    const overlapsConfirmed = confirmedQuotesLower.some(
      (cq) => qLower.includes(cq) || cq.includes(qLower)
    );
    return !overlapsConfirmed;
  });

  const aiValidation = validateItems(rawText, novelProposals);

  // Enforce context guard on AI Confirmed items so negated/questioned/hedged/hypothetical
  // quotes can never bypass validation even if passed directly to mergeAiProposals.
  let contextRejected = 0;
  const contextCheckedItems = aiValidation.items.map((item) => {
    if (item.label === 'Confirmed' && item.verified === true) {
      const ctx = validateAiConfirmedContext(rawText, item.quote, item.decisionKey);
      if (!ctx.ok) {
        contextRejected += 1;
        return {
          ...item,
          label: 'Missing',
          quote: '',
          verified: false,
          validationError: `Quote appears in a ${ctx.reason} context and cannot be marked Confirmed.`,
          note: `${item.note ? `${item.note} ` : ''}(Moved to Missing: quote appears in a ${ctx.reason} context.)`,
        };
      }
    }
    return item;
  });

  const aiVerifiedCount = Math.max(0, aiValidation.stats.verifiedQuotes - contextRejected);
  const aiFailedCount = aiValidation.stats.failedQuotes + contextRejected;

  const combinedItems = [...ruleAnalysis.items, ...contextCheckedItems];

  const totalAttemptedQuotes =
    ruleAnalysis.validatorStats.totalAttemptedQuotes + aiValidation.stats.totalAttemptedQuotes;
  const verifiedQuotes =
    ruleAnalysis.validatorStats.verifiedQuotes + aiVerifiedCount;
  const failedQuotes =
    ruleAnalysis.validatorStats.failedQuotes + aiFailedCount;

  // Upgrade Missing decisions ONLY if an AI item is Confirmed AND verified
  const updatedDecisions = ruleAnalysis.decisions.map((dec) => {
    if (dec.status === 'Confirmed') return dec;
    const verifiedMatch = contextCheckedItems.find(
      (it) => it.label === 'Confirmed' && it.verified === true && it.decisionKey === dec.key
    );
    if (!verifiedMatch) return dec;
    return {
      ...dec,
      status: 'Confirmed',
      quote: verifiedMatch.quote,
      note: `${verifiedMatch.note} (Verified AI proposal)`,
      question: '',
    };
  });

  return {
    ...ruleAnalysis,
    items: combinedItems,
    decisions: updatedDecisions,
    validatorStats: {
      verifiedQuotes,
      totalAttemptedQuotes,
      failedQuotes,
      label: `${verifiedQuotes} of ${totalAttemptedQuotes} quotes verified`,
    },
    aiStats: {
      proposed: rawProposals.length,
      addedVerified: aiVerifiedCount,
      rejected: aiFailedCount,
    },
  };
}

/**
 * Calls the tiny server-side AI proxy with a strict timeout.
 * Never throws uncaught errors; returns { ok, proposals, error, provider }.
 */
export async function requestAiExtraction(
  rawText,
  { endpoint = '/api/extract', timeoutMs = 10000, fetchImpl = fetch } = {}
) {
  if (!rawText || !rawText.trim()) {
    return { ok: false, proposals: [], error: 'Paste a client request first.' };
  }

  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;

  try {
    const response = await fetchImpl(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: rawText }),
      signal: controller?.signal,
    });

    const data = await response.json().catch(() => null);

    if (!response.ok) {
      return {
        ok: false,
        proposals: [],
        error: data?.error || `AI endpoint unavailable (HTTP ${response.status}). Local rule analysis is active.`,
      };
    }

    const proposals = parseStrictAiProposals(data);
    return {
      ok: true,
      proposals,
      provider: data?.provider || 'server',
      error: null,
    };
  } catch (err) {
    const isAbort = err?.name === 'AbortError';
    return {
      ok: false,
      proposals: [],
      error: isAbort
        ? 'AI extraction timed out after 10s. Local rule analysis remains active.'
        : 'AI endpoint unreachable. Local rule analysis remains active.',
    };
  } finally {
    if (timer) clearTimeout(timer);
  }
}
