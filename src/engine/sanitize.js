/**
 * Security & text normalization utilities.
 * All pasted client text is treated as untrusted plain text.
 * Never inject raw HTML; escape if converting to markup or render as React text nodes.
 */

export const MAX_RECOMMENDED_CHARS = 25000;

/**
 * Escapes HTML special characters so untrusted text is safe in any string context.
 */
export function escapeHtml(str) {
  if (typeof str !== 'string') return '';
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Normalizes line endings without altering character content used for substring matching.
 */
export function normalizeInputText(raw) {
  if (typeof raw !== 'string') return '';
  return raw.replace(/\r\n/g, '\n');
}

/**
 * Splits raw text into highlighted and plain segments using verified item quotes.
 * Operates strictly on character offsets and returns plain-text segments for React rendering.
 */
export function buildHighlightSegments(rawText, items) {
  if (!rawText) return [];

  const lowerText = rawText.toLowerCase();
  const spans = [];

  for (const item of items) {
    if (!item || (item.label !== 'Confirmed' && item.label !== 'Unclear')) continue;
    if (typeof item.quote !== 'string' || !item.quote.trim()) continue;

    const lowerQuote = item.quote.toLowerCase();
    let startIdx = 0;
    while (startIdx < lowerText.length) {
      const found = lowerText.indexOf(lowerQuote, startIdx);
      if (found === -1) break;
      spans.push({
        start: found,
        end: found + lowerQuote.length,
        label: item.label,
        itemId: item.id,
        title: item.title,
      });
      startIdx = found + Math.max(1, lowerQuote.length);
    }
  }

  if (spans.length === 0) {
    return [{ text: rawText, highlighted: false }];
  }

  // Sort by start ascending, then Unclear priority over Confirmed, then longer spans first
  spans.sort((a, b) => {
    if (a.start !== b.start) return a.start - b.start;
    if (a.label !== b.label) return a.label === 'Unclear' ? -1 : 1;
    return b.end - a.end;
  });

  // Merge/resolve overlapping spans cleanly without dropping text
  const accepted = [];
  let cursor = 0;
  for (const span of spans) {
    if (span.start < cursor) {
      // Skip overlapping shorter/later spans to keep segment slicing clean
      continue;
    }
    accepted.push(span);
    cursor = span.end;
  }

  const segments = [];
  let pos = 0;
  for (const span of accepted) {
    if (span.start > pos) {
      segments.push({
        text: rawText.slice(pos, span.start),
        highlighted: false,
      });
    }
    segments.push({
      text: rawText.slice(span.start, span.end),
      highlighted: true,
      label: span.label,
      itemId: span.itemId,
      title: span.title,
    });
    pos = span.end;
  }

  if (pos < rawText.length) {
    segments.push({
      text: rawText.slice(pos),
      highlighted: false,
    });
  }

  return segments;
}
