/**
 * Cold start on free hosting: the server sleeps when idle, and the first requests after that time
 * out or get 502/503/504 from the host while it boots (often 30-60 s). Those are retried with
 * back-off; a definite answer (404, or our own 503 DB_UNAVAILABLE) is not "waking".
 */
export const WAKE_DELAYS_MS = Object.freeze([2000, 3000, 5000, 8000, 10000, 15000, 20000, 30000, 30000]);

export function isWakingError(res) {
  if (!res || res.ok) return false;
  if (res.code === 'TIMEOUT' || res.code === 'OFFLINE') return true;
  if (res.code === 'DB_UNAVAILABLE') return false; // our server answered: it is awake
  return [502, 503, 504].includes(res.status);
}

const sleep = (ms, signal) =>
  new Promise((resolve) => {
    const t = setTimeout(resolve, ms);
    signal?.addEventListener('abort', () => {
      clearTimeout(t);
      resolve();
    });
  });

/**
 * Calls `attempt()` until it returns something that is not a waking error, or the delays run out.
 * `onWaking(n)` is called before each retry. Returns the last result, with `gaveUp: true` if the
 * server never woke. Stops early (returning null) when `signal` is aborted.
 */
export async function retryWhileWaking(attempt, { delays = WAKE_DELAYS_MS, onWaking, signal, isWaking = isWakingError } = {}) {
  let res = await attempt();
  for (let i = 0; i < delays.length && isWaking(res); i += 1) {
    if (signal?.aborted) return null;
    onWaking?.(i + 1);
    await sleep(delays[i], signal);
    if (signal?.aborted) return null;
    res = await attempt();
  }
  if (signal?.aborted) return null;
  return isWaking(res) ? { ...res, gaveUp: true } : res;
}
