import { describe, expect, it } from 'vitest';
import { AI_FAILURE_MESSAGES, aiFailureKind, aiFailureMessage } from '../src/api/aiMessages.js';

describe('AI failure messages', () => {
  it.each([
    ['503 busy', { status: 503, code: 'AI_UPSTREAM_ERROR', kind: 'busy' }, 'busy'],
    ['429 from the provider', { status: 503, code: 'AI_UPSTREAM_ERROR', kind: 'rate-limited' }, 'rate-limited'],
    ['429 from our per-IP limit', { status: 429, code: 'RATE_LIMITED' }, 'rate-limited'],
    ['daily quota', { status: 429, code: 'AI_DAILY_CAP_REACHED', kind: 'quota' }, 'quota'],
    ['server-side timeout', { status: 504, code: 'AI_TIMEOUT', kind: 'timeout' }, 'timeout'],
    ['browser timeout', { status: 0, code: 'TIMEOUT' }, 'timeout'],
    ['bad JSON from the model', { status: 502, code: 'AI_MALFORMED_JSON', kind: 'bad-json' }, 'bad-json'],
    ['host error page (not JSON)', { status: 502, code: 'HTTP_502' }, 'unavailable'],
    ['no connection', { status: 0, code: 'OFFLINE' }, 'offline'],
    ['not configured', { status: 503, code: 'AI_UNAVAILABLE' }, 'not-configured'],
    ['unknown kind falls back to the code', { status: 429, code: 'X', kind: 'nonsense' }, 'rate-limited'],
  ])('%s', (_name, res, kind) => {
    expect(aiFailureKind(res)).toBe(kind);
    expect(aiFailureMessage(res)).toBe(AI_FAILURE_MESSAGES[kind]);
  });

  it('every message is one line and says the rule-based review is unchanged', () => {
    for (const msg of Object.values(AI_FAILURE_MESSAGES)) {
      expect(msg).not.toMatch(/\n/);
      expect(msg).toContain('Your rule-based review is unchanged.');
      expect(msg.length).toBeLessThan(140);
    }
  });
});
