/**
 * Shared limits and input cleaning for the client questionnaire (Stage 3).
 * Used by the server (validation) and the UI (counters, maxLength). No imports, so the server
 * runtime image only needs this one file.
 */
export const QUESTIONNAIRE_LIMITS = Object.freeze({
  titleMax: 120,
  noteMax: 1000,
  questionsMax: 30,
  questionMax: 500,
  answerMax: 4000,
  expiryDays: Object.freeze([1, 3, 7, 14]),
  defaultExpiryDays: 7,
  // After the client link expires, answers stay readable to the owner this many days, then are deleted.
  retentionDays: 7,
});

const DAY_MS = 86_400_000;
const fmtDate = (ms) => new Date(ms).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });

/** When answers are deleted: expiry + retention days. */
export const deletionDate = (expiresAt, retentionDays = QUESTIONNAIRE_LIMITS.retentionDays) =>
  new Date(Date.parse(expiresAt) + retentionDays * DAY_MS).toISOString();

/** Retention, stated plainly. With dates when `expiresAt` is known, otherwise in days. */
export function retentionSentence({ expiryDays, expiresAt, retentionDays = QUESTIONNAIRE_LIMITS.retentionDays, audience = 'owner' }) {
  const who = audience === 'client' ? 'the person who sent it' : 'you (owner link)';
  if (expiresAt) {
    return `The link expires on ${fmtDate(Date.parse(expiresAt))}. After that, the answers stay readable to ${who} for ${retentionDays} more days, then they are deleted (by ${fmtDate(Date.parse(deletionDate(expiresAt, retentionDays)))}).`;
  }
  return `The link expires after ${expiryDays} day${expiryDays === 1 ? '' : 's'}. After that, the answers stay readable to ${who} for ${retentionDays} more days, then they are deleted.`;
}

export const DEFAULT_QUESTIONNAIRE_TITLE = 'A few questions about your project';

// C0 control characters except tab and newline, plus DEL and C1 controls.
// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u0008\u000B-\u001F\u007F-\u009F]/g;

/** Normalises user text: CRLF -> LF, drops control characters, trims. Returns '' for non-strings. */
export function cleanQuestionnaireText(value, { singleLine = false } = {}) {
  if (typeof value !== 'string') return '';
  let s = value.replace(/\r\n?/g, '\n').replace(CONTROL_CHARS, '');
  if (singleLine) s = s.replace(/\s+/g, ' ');
  return s.trim();
}
