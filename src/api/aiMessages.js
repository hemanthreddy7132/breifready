/**
 * One-line messages for AI failures. The rule-based result is never touched by an AI failure,
 * so every message says so.
 */
const KEEP = 'Your rule-based review is unchanged.';

/** Names shown for the server's AI providers (consent notice, "answered by"). */
export const AI_PROVIDER_LABELS = Object.freeze({ gemini: 'Google Gemini', groq: 'Groq' });

export const providerLabel = (name) => AI_PROVIDER_LABELS[name] || name;

/** "Google Gemini", "Google Gemini or Groq", "A, B or C". */
export function providerList(names) {
  const labels = (names || []).map(providerLabel);
  if (labels.length <= 1) return labels[0] || '';
  return `${labels.slice(0, -1).join(', ')} or ${labels[labels.length - 1]}`;
}

export const AI_FAILURE_MESSAGES = Object.freeze({
  busy: `The AI service is busy right now. ${KEEP} Try AI again in a minute.`,
  'rate-limited': `Too many AI requests right now. ${KEEP} Try again in a minute.`,
  quota: `Today's AI quota is used up. ${KEEP} AI is available again tomorrow.`,
  timeout: `The AI took too long to answer. ${KEEP} Try again.`,
  'bad-json': `The AI sent back an answer BriefReady could not read, so none of it was used. ${KEEP}`,
  'not-configured': `AI is not set up on this server. ${KEEP}`,
  offline: `Could not reach the server for AI. ${KEEP}`,
  unavailable: `AI is unavailable right now. ${KEEP}`,
});

/** @param {{code?: string, kind?: string, status?: number}} res a failed extractWithAi() result */
export function aiFailureKind(res) {
  if (res?.kind && AI_FAILURE_MESSAGES[res.kind]) return res.kind;
  switch (res?.code) {
    case 'TIMEOUT':
    case 'AI_TIMEOUT':
      return 'timeout';
    case 'OFFLINE':
      return 'offline';
    case 'AI_MALFORMED_JSON':
      return 'bad-json';
    case 'AI_DAILY_CAP_REACHED':
      return 'quota';
    case 'RATE_LIMITED':
      return 'rate-limited';
    case 'AI_UNAVAILABLE':
      return 'not-configured';
    default:
      return res?.status === 429 ? 'rate-limited' : 'unavailable';
  }
}

export const aiFailureMessage = (res) => AI_FAILURE_MESSAGES[aiFailureKind(res)];
