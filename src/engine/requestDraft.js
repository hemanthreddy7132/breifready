/**
 * Keeps the request being typed in step 1 across a refresh, in this browser tab only.
 *
 * sessionStorage (not localStorage): the draft survives a reload but is dropped when the tab is
 * closed, and it never leaves the browser. "Delete all local data" clears it too.
 */
export const REQUEST_DRAFT_KEY = 'briefready.requestDraft.v1';
export const MAX_REQUEST_DRAFT_CHARS = 100_000;

function storage(win) {
  try {
    return (win ?? globalThis.window)?.sessionStorage ?? null;
  } catch {
    return null; // storage blocked (privacy mode, sandboxed frame)
  }
}

export function readRequestDraft(win) {
  try {
    const v = storage(win)?.getItem(REQUEST_DRAFT_KEY);
    return typeof v === 'string' && v.trim() && v.length <= MAX_REQUEST_DRAFT_CHARS ? v : '';
  } catch {
    return '';
  }
}

export function writeRequestDraft(text, win) {
  const s = storage(win);
  if (!s) return;
  try {
    if (typeof text === 'string' && text.trim() && text.length <= MAX_REQUEST_DRAFT_CHARS) s.setItem(REQUEST_DRAFT_KEY, text);
    else s.removeItem(REQUEST_DRAFT_KEY);
  } catch {
    // quota or blocked storage: the draft is simply not kept
  }
}

export function clearRequestDraft(win) {
  try {
    storage(win)?.removeItem(REQUEST_DRAFT_KEY);
  } catch {
    // ignore
  }
}
