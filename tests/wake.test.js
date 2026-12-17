import { describe, expect, it, vi } from 'vitest';
import { isWakingError, retryWhileWaking } from '../src/api/wake.js';

describe('cold start: waking errors', () => {
  it('treats timeouts, network errors and host 502/503/504 as "waking"', () => {
    expect(isWakingError({ ok: false, code: 'TIMEOUT', status: 0 })).toBe(true);
    expect(isWakingError({ ok: false, code: 'OFFLINE', status: 0 })).toBe(true);
    for (const status of [502, 503, 504]) expect(isWakingError({ ok: false, code: `HTTP_${status}`, status })).toBe(true);
  });

  it('does not treat a definite answer as waking (404, no API, our own DB_UNAVAILABLE, success)', () => {
    expect(isWakingError({ ok: false, code: 'NOT_FOUND', status: 404 })).toBe(false);
    expect(isWakingError({ ok: false, code: 'NOT_AN_API', status: 200 })).toBe(false);
    expect(isWakingError({ ok: false, code: 'DB_UNAVAILABLE', status: 503 })).toBe(false);
    expect(isWakingError({ ok: true, status: 200 })).toBe(false);
    expect(isWakingError(null)).toBe(false);
  });

  it('retries while waking and returns the first real answer', async () => {
    const answers = [{ ok: false, code: 'TIMEOUT' }, { ok: false, status: 503, code: 'HTTP_503' }, { ok: true, online: true }];
    const attempt = vi.fn(async () => answers.shift());
    const onWaking = vi.fn();
    const res = await retryWhileWaking(attempt, { delays: [0, 0, 0, 0], onWaking });
    expect(res).toEqual({ ok: true, online: true });
    expect(attempt).toHaveBeenCalledTimes(3);
    expect(onWaking.mock.calls.map((c) => c[0])).toEqual([1, 2]);
  });

  it('gives up after the last delay and says so', async () => {
    const attempt = vi.fn(async () => ({ ok: false, code: 'OFFLINE' }));
    const res = await retryWhileWaking(attempt, { delays: [0, 0] });
    expect(attempt).toHaveBeenCalledTimes(3);
    expect(res.gaveUp).toBe(true);
  });

  it('does not retry a definite failure', async () => {
    const attempt = vi.fn(async () => ({ ok: false, code: 'NOT_FOUND', status: 404 }));
    const res = await retryWhileWaking(attempt, { delays: [0, 0] });
    expect(attempt).toHaveBeenCalledTimes(1);
    expect(res.gaveUp).toBeUndefined();
  });

  it('stops when aborted (page closed)', async () => {
    const ctrl = new AbortController();
    const attempt = vi.fn(async () => {
      ctrl.abort();
      return { ok: false, code: 'OFFLINE' };
    });
    expect(await retryWhileWaking(attempt, { delays: [10_000], signal: ctrl.signal })).toBeNull();
    expect(attempt).toHaveBeenCalledTimes(1);
  });
});
