/**
 * Grounding Validator
 * Hard rule: Every Confirmed and Unclear item MUST quote an exact substring of the
 * pasted text (case-insensitive). Any item failing validation moves to Missing.
 */

/**
 * Checks whether `quote` is a non-empty exact case-insensitive substring of `rawText`.
 */
export function isExactGroundedQuote(rawText, quote) {
  if (typeof rawText !== 'string' || typeof quote !== 'string') return false;
  const trimmed = quote.trim();
  if (!trimmed) return false;
  return rawText.toLowerCase().includes(trimmed.toLowerCase());
}

/**
 * Finds the exact slice from `rawText` matching `quote` case-insensitively,
 * preserving the client's original casing.
 */
export function recoverOriginalCasing(rawText, quote) {
  if (!isExactGroundedQuote(rawText, quote)) return '';
  const idx = rawText.toLowerCase().indexOf(quote.trim().toLowerCase());
  return rawText.slice(idx, idx + quote.trim().length);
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
