/**
 * Grounding Validator
 * Hard rule: Every Confirmed and Unclear item MUST quote an exact substring of the
 * pasted text (case-insensitive). Any item failing validation moves to Missing.
 */

/**
 * Builds a mapping between UTF-16 indices in `rawText.toLowerCase()` and `rawText`
 * so case-folding expansions (such as Turkish dotted capital 'İ' -> 'i\u0307') never
 * shift slice offsets.
 */
function buildLowerIndexMap(rawText) {
  const startMap = [];
  const endMap = [];
  let lowerText = '';

  for (let i = 0; i < rawText.length; i += 1) {
    const code = rawText.charCodeAt(i);
    // Keep UTF-16 surrogate pairs together
    const isSurrogatePair =
      code >= 0xd800 && code <= 0xdbff && i + 1 < rawText.length &&
      rawText.charCodeAt(i + 1) >= 0xdc00 && rawText.charCodeAt(i + 1) <= 0xdfff;
    const chEnd = isSurrogatePair ? i + 2 : i + 1;
    const lowered = rawText.slice(i, chEnd).toLowerCase();
    for (let j = 0; j < lowered.length; j += 1) {
      startMap.push(i);
      endMap.push(chEnd);
    }
    lowerText += lowered;
    if (isSurrogatePair) i += 1;
  }

  return { lowerText, startMap, endMap };
}

/**
 * Finds all case-insensitive occurrences of `quote` in `rawText` and returns exact
 * `[start, end)` offsets in `rawText` (Unicode-safe).
 */
export function findQuoteMatches(rawText, quote, { firstOnly = false } = {}) {
  if (typeof rawText !== 'string' || typeof quote !== 'string') return [];
  const trimmed = quote.trim();
  if (!trimmed) return [];

  const lowerQuote = trimmed.toLowerCase();
  const simpleLower = rawText.toLowerCase();

  // Fast path when case-folding did not change string length
  if (simpleLower.length === rawText.length && lowerQuote.length === trimmed.length) {
    const spans = [];
    let pos = 0;
    while (pos < simpleLower.length) {
      const found = simpleLower.indexOf(lowerQuote, pos);
      if (found === -1) break;
      spans.push({ start: found, end: found + lowerQuote.length });
      if (firstOnly) return spans;
      pos = found + Math.max(1, lowerQuote.length);
    }
    return spans;
  }

  // Unicode-safe mapped path (handles 'İ' -> 'i\u0307', etc.)
  const { lowerText, startMap, endMap } = buildLowerIndexMap(rawText);
  const spans = [];
  let pos = 0;
  while (pos < lowerText.length) {
    const found = lowerText.indexOf(lowerQuote, pos);
    if (found === -1) break;
    const endIdx = found + lowerQuote.length - 1;
    const origStart = startMap[found];
    const origEnd = endMap[endIdx];
    if (origStart !== undefined && origEnd !== undefined && origEnd > origStart) {
      spans.push({ start: origStart, end: origEnd });
      if (firstOnly) return spans;
    }
    pos = found + Math.max(1, lowerQuote.length);
  }
  return spans;
}

/**
 * Checks whether `quote` is a non-empty exact case-insensitive substring of `rawText`.
 */
export function isExactGroundedQuote(rawText, quote) {
  return findQuoteMatches(rawText, quote, { firstOnly: true }).length > 0;
}

/**
 * Finds the exact slice from `rawText` matching `quote` case-insensitively,
 * preserving the client's original casing (Unicode-safe).
 */
export function recoverOriginalCasing(rawText, quote) {
  const matches = findQuoteMatches(rawText, quote, { firstOnly: true });
  if (!matches.length) return '';
  return rawText.slice(matches[0].start, matches[0].end);
}

/**
 * Validates an array of extracted items against `rawText`.
 * Items with label "Confirmed" or "Unclear" that lack an exact substring quote
 * are downgraded to "Missing" and flagged as unverified.
 *
 * Returns { items, stats } where stats includes:
 * - verifiedQuotes: number of items whose quote matched verbatim
 * - totalAttemptedQuotes: number of items that were Confirmed or Unclear before validation
 * - failedQuotes: number of items downgraded to Missing due to missing/mismatched quotes
 * - label: formatted string "N of N quotes verified"
 */
export function validateItems(rawText, rawItems) {
  const safeText = typeof rawText === 'string' ? rawText : '';
  const list = Array.isArray(rawItems) ? rawItems : [];

  let totalAttemptedQuotes = 0;
  let verifiedQuotes = 0;
  let failedQuotes = 0;

  const validatedItems = list.map((item) => {
    const normalized = {
      id: item?.id || `item-${Math.random().toString(36).slice(2, 9)}`,
      label: item?.label || 'Missing',
      title: String(item?.title || 'Untitled point'),
      quote: typeof item?.quote === 'string' ? item.quote : '',
      note: String(item?.note || ''),
      question: String(item?.question || ''),
      priority: normalizePriority(item?.priority),
      category: item?.category || 'general',
      decisionKey: item?.decisionKey || null,
      source: item?.source || 'rules',
    };

    if (normalized.label === 'Confirmed' || normalized.label === 'Unclear') {
      totalAttemptedQuotes += 1;

      if (isExactGroundedQuote(safeText, normalized.quote)) {
        verifiedQuotes += 1;
        return {
          ...normalized,
          quote: recoverOriginalCasing(safeText, normalized.quote),
          verified: true,
        };
      }

      failedQuotes += 1;
      return {
        ...normalized,
        label: 'Missing',
        rejectedQuote: normalized.quote,
        quote: '',
        verified: false,
        note: normalized.note
          ? `${normalized.note} [Quote verification failed — moved to Missing because the quote was not found verbatim in the request.]`
          : 'Quote verification failed — moved to Missing because the quote was not found verbatim in the request.',
        question:
          normalized.question ||
          `Please clarify "${normalized.title}" explicitly in writing so we do not make assumptions.`,
      };
    }

    return {
      ...normalized,
      label: 'Missing',
      quote: '',
      verified: null,
    };
  });

  return {
    items: validatedItems,
    stats: {
      verifiedQuotes,
      totalAttemptedQuotes,
      failedQuotes,
      label: `${verifiedQuotes} of ${totalAttemptedQuotes} quotes verified`,
    },
  };
}

function normalizePriority(priority) {
  const allowed = ['blocking', 'high', 'medium', 'low'];
  const p = String(priority || '').toLowerCase();
  return allowed.includes(p) ? p : 'medium';
}
