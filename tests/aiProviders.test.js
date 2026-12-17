/**
 * Stage 7: ordered AI provider chain (AI_PROVIDERS), e.g. Gemini then Groq.
 * No network: a fake fetch routes by URL. No real keys.
 */
import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { loadConfig, parseProviderList } from '../server/config.js';
import { checkAiHealth, createAiHealthTracker, runVerifiedAiExtraction } from '../server/aiService.js';
import { createApp } from '../server/app.js';
import { AI_FAILURE_MESSAGES, aiFailureMessage, providerList } from '../src/api/aiMessages.js';

const TEXT = 'We need an online store with a wishlist. Budget is $5,000.';
const GOOD = { proposals: [{ label: 'Confirmed', title: 'Wishlist', quote: 'a wishlist', note: '', question: '', priority: 'low', category: 'feature', decisionKey: null }] };

const cfg = (extra = {}) =>
  loadConfig({
    NODE_ENV: 'test',
    DATABASE_URL: '',
    ALLOWED_ORIGINS: 'http://localhost:5173',
    AI_PROVIDERS: 'gemini,groq',
    GEMINI_API_KEY: 'test-gemini',
    GEMINI_MODEL: 'gemini-test',
    GEMINI_FALLBACK_MODEL: '',
    GROQ_API_KEY: 'test-groq',
    GROQ_MODEL: 'groq-test',
    AI_TIMEOUT_MS: '250',
    AI_PROVIDER_TIMEOUT_MS: '400',
    AI_TOTAL_TIMEOUT_MS: '1500',
    AI_DAILY_CAP: '200',
    ...extra,
  });

const json = (body, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => body });
const geminiBody = (obj) => json({ candidates: [{ content: { parts: [{ text: typeof obj === 'string' ? obj : JSON.stringify(obj) }] } }] });
const groqBody = (obj) => json({ choices: [{ message: { content: typeof obj === 'string' ? obj : JSON.stringify(obj) } }] });
const hang = (signal) =>
  new Promise((_, reject) => {
    signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
  });

/** behaviours: { gemini: 'ok'|503|429|'timeout'|'network'|'badjson'|'schema'|fn, groq: ... } */
function fakeFetch(behaviours) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    const name = url.includes('generativelanguage.googleapis.com') ? 'gemini' : url.includes('api.groq.com') ? 'groq' : 'other';
    calls.push({ name, url, init });
    const b = behaviours[name];
    const body = name === 'gemini' ? geminiBody : groqBody;
    if (typeof b === 'function') return b(init, body);
    if (b === 'ok') return body(GOOD);
    if (b === 'timeout') return hang(init.signal);
    if (b === 'network') throw new TypeError('fetch failed');
    if (b === 'badjson') return body('Sure! Here is what I found: a wishlist.');
    if (b === 'schema') return body({ items: [] });
    if (typeof b === 'number') return json({ error: 'x' }, b);
    throw new Error(`unexpected call to ${name}`);
  };
  return { fetchImpl, calls, names: () => calls.map((c) => c.name) };
}

describe('AI_PROVIDERS config', () => {
  it('keeps known names in order, lower case, without repeats; defaults to gemini', () => {
    expect(parseProviderList('Gemini, groq ,foo,groq')).toEqual(['gemini', 'groq']);
    expect(parseProviderList('groq,gemini')).toEqual(['groq', 'gemini']);
    expect(parseProviderList(undefined)).toEqual(['gemini']);
    expect(parseProviderList('  ')).toEqual(['gemini']);
  });
});

describe('provider chain order', () => {
  it('asks the first provider only when it answers', async () => {
    const f = fakeFetch({ gemini: 'ok', groq: 'ok' });
    const res = await runVerifiedAiExtraction(TEXT, cfg(), f.fetchImpl, null, { enableLogging: false });
    expect(res.ok).toBe(true);
    expect([res.provider, res.model]).toEqual(['gemini', 'gemini-test']);
    expect(f.names()).toEqual(['gemini']);
  });

  it('follows AI_PROVIDERS order (groq first)', async () => {
    const f = fakeFetch({ gemini: 'ok', groq: 'ok' });
    const res = await runVerifiedAiExtraction(TEXT, cfg({ AI_PROVIDERS: 'groq,gemini' }), f.fetchImpl, null, { enableLogging: false });
    expect(res.provider).toBe('groq');
    expect(f.names()).toEqual(['groq']);
  });

  it('skips a listed provider that has no key', async () => {
    const f = fakeFetch({ groq: 'ok' });
    const res = await runVerifiedAiExtraction(TEXT, cfg({ GEMINI_API_KEY: '' }), f.fetchImpl, null, { enableLogging: false });
    expect(res.provider).toBe('groq');
    expect(f.names()).toEqual(['groq']);
  });

  it('sends Groq the key only in the Authorization header, with JSON mode and the configured model', async () => {
    const f = fakeFetch({ groq: 'ok' });
    await runVerifiedAiExtraction(TEXT, cfg({ AI_PROVIDERS: 'groq' }), f.fetchImpl, null, { enableLogging: false });
    const { url, init } = f.calls[0];
    expect(url).toBe('https://api.groq.com/openai/v1/chat/completions');
    expect(url).not.toContain('test-groq');
    expect(init.headers.Authorization).toBe('Bearer test-groq');
    const body = JSON.parse(init.body);
    expect(body.model).toBe('groq-test');
    expect(body.response_format).toEqual({ type: 'json_object' });
    expect(body.messages.at(-1).content).toContain(TEXT);
  });
});

describe('fallback to the next provider on each failure type', () => {
  for (const [label, failure] of [
    ['503 busy', 503],
    ['429 rate limited', 429],
    ['timeout', 'timeout'],
    ['network error', 'network'],
    ['non-JSON output', 'badjson'],
    ['JSON without "proposals"', 'schema'],
    ['other upstream error (500)', 500],
  ]) {
    it(`Gemini ${label} -> Groq answers, and the response says so`, async () => {
      const f = fakeFetch({ gemini: failure, groq: 'ok' });
      const res = await runVerifiedAiExtraction(TEXT, cfg(), f.fetchImpl, null, { enableLogging: false });
      expect(res.ok).toBe(true);
      expect(res.provider).toBe('groq');
      expect(res.model).toBe('groq-test');
      expect(res.proposals.map((p) => p.quote)).toEqual(['a wishlist']);
      expect(f.names().at(-1)).toBe('groq');
    });
  }

  it('a hanging first provider is cut at AI_PROVIDER_TIMEOUT_MS and the whole chain stays within AI_TOTAL_TIMEOUT_MS', async () => {
    const f = fakeFetch({ gemini: 'timeout', groq: 'timeout' });
    const t0 = Date.now();
    const res = await runVerifiedAiExtraction(TEXT, cfg({ AI_TIMEOUT_MS: '5000', AI_PROVIDER_TIMEOUT_MS: '300', AI_TOTAL_TIMEOUT_MS: '900' }), f.fetchImpl, null, { enableLogging: false });
    const elapsed = Date.now() - t0;
    expect(res.ok).toBe(false);
    expect(f.names()).toContain('groq'); // the first provider did not use up the whole budget
    expect(elapsed).toBeLessThan(900 + 300);
  });

  it('defaults keep the chain under about 20 s', () => {
    const c = loadConfig({ AI_TIMEOUT_MS: '', AI_PROVIDER_TIMEOUT_MS: '', AI_TOTAL_TIMEOUT_MS: '' });
    expect(c.aiTotalTimeoutMs).toBe(19000);
    expect(c.aiProviderTimeoutMs).toBeLessThan(c.aiTotalTimeoutMs);
  });
});

describe('all providers failing', () => {
  it('gives one clean "AI unavailable" answer; the rule-based review is untouched', async () => {
    const f = fakeFetch({ gemini: 503, groq: 'badjson' });
    const res = await runVerifiedAiExtraction(TEXT, cfg(), f.fetchImpl, null, { enableLogging: false });
    expect(res).toMatchObject({ ok: false, status: 503, code: 'AI_ALL_PROVIDERS_FAILED', kind: 'unavailable', tried: ['gemini', 'groq'] });
    expect(res.error).toBe('AI unavailable, rule-based review still works.');
    expect(aiFailureMessage(res)).toBe(AI_FAILURE_MESSAGES.unavailable);
    expect(aiFailureMessage(res)).toBe('AI is unavailable right now. Your rule-based review is unchanged.');
  });

  it('through the API: 503 with kind "unavailable", and nothing proposed', async () => {
    const f = fakeFetch({ gemini: 'network', groq: 429 });
    const { app } = createApp({ config: cfg(), fetchImpl: f.fetchImpl, enableLogging: false });
    const res = await request(app).post('/api/extract').send({ text: TEXT });
    expect([res.status, res.body.code, res.body.kind]).toEqual([503, 'AI_ALL_PROVIDERS_FAILED', 'unavailable']);
    expect(res.body.proposals).toBeUndefined();
  });
});

describe('limits are shared across providers', () => {
  it('the daily cap counts every provider called', async () => {
    const tracker = createAiHealthTracker();
    const f = fakeFetch({ gemini: 503, groq: 'ok' });
    const config = cfg({ AI_DAILY_CAP: '2' });
    const first = await runVerifiedAiExtraction(TEXT, config, f.fetchImpl, tracker, { enableLogging: false });
    expect(first.provider).toBe('groq');
    expect(tracker.dailyCount).toBe(2); // Gemini and Groq
    const before = f.calls.length;
    const second = await runVerifiedAiExtraction(TEXT, config, f.fetchImpl, tracker, { enableLogging: false });
    expect([second.status, second.code, second.kind]).toEqual([429, 'AI_DAILY_CAP_REACHED', 'quota']);
    expect(f.calls.length).toBe(before); // no provider called once the cap is reached
  });

  it('reaching the cap mid-chain stops before the next provider', async () => {
    const tracker = createAiHealthTracker();
    const f = fakeFetch({ gemini: 503, groq: 'ok' });
    const res = await runVerifiedAiExtraction(TEXT, cfg({ AI_DAILY_CAP: '1' }), f.fetchImpl, tracker, { enableLogging: false });
    expect(res.code).toBe('AI_DAILY_CAP_REACHED');
    expect(f.names()).not.toContain('groq');
  });

  it('the per-IP extract limit counts requests whichever provider answers', async () => {
    const f = fakeFetch({ gemini: 503, groq: 'ok' });
    const { app } = createApp({ config: cfg({ RATE_LIMIT_EXTRACT_MAX: '1' }), fetchImpl: f.fetchImpl, enableLogging: false });
    expect((await request(app).post('/api/extract').send({ text: TEXT })).body.provider).toBe('groq');
    const second = await request(app).post('/api/extract').send({ text: TEXT });
    expect([second.status, second.body.code]).toEqual([429, 'RATE_LIMITED']);
  });
});

describe('the second provider goes through the same validator', () => {
  it('a hallucinated quote from Groq is rejected; only verbatim quotes are returned', async () => {
    const groq = (_init, body) =>
      body({
        proposals: [
          GOOD.proposals[0],
          { label: 'Confirmed', title: 'Deadline', quote: 'launch by 1 March 2027', note: '', question: '', priority: 'high', category: 'date', decisionKey: 'deadline' },
          { label: 'Confirmed', title: 'No quote', quote: '', note: '' },
        ],
      });
    const f = fakeFetch({ gemini: 503, groq });
    const res = await runVerifiedAiExtraction(TEXT, cfg(), f.fetchImpl, null, { enableLogging: false });
    expect(res.provider).toBe('groq');
    expect(res.proposals.map((p) => p.quote)).toEqual(['a wishlist']);
    expect(res.proposals.every((p) => p.verified && p.source === 'ai')).toBe(true);
    expect(res.rejectedCount).toBe(2);
  });
});

describe('health per provider, probed at most once per TTL', () => {
  it('reports each listed provider and caches the probes', async () => {
    const f = fakeFetch({ gemini: 503, groq: (_i, body) => body({ proposals: [] }) });
    const tracker = createAiHealthTracker();
    const config = cfg({ AI_PROVIDERS: 'gemini,groq' });
    const h1 = await checkAiHealth(config, f.fetchImpl, tracker, { enableLogging: false });
    expect(h1).toEqual({
      configured: true,
      available: true,
      provider: 'groq',
      providers: [
        { name: 'gemini', label: 'Google Gemini', configured: true, available: false, reason: 'AI_UPSTREAM_ERROR' },
        { name: 'groq', label: 'Groq', configured: true, available: true },
      ],
    });
    const probes = f.calls.length;
    expect(probes).toBe(2);
    await checkAiHealth(config, f.fetchImpl, tracker, { enableLogging: false });
    await checkAiHealth(config, f.fetchImpl, tracker, { enableLogging: false });
    expect(f.calls.length).toBe(probes); // cached: no new upstream calls
  });

  it('concurrent health requests share one probe per provider', async () => {
    const f = fakeFetch({ gemini: 'ok', groq: 'ok' });
    const tracker = createAiHealthTracker();
    await Promise.all([1, 2, 3, 4].map(() => checkAiHealth(cfg(), f.fetchImpl, tracker, { enableLogging: false })));
    expect(f.names().sort()).toEqual(['gemini', 'groq']);
  });

  it('a listed provider without a key is reported as not configured and never called', async () => {
    const f = fakeFetch({ gemini: 'ok' });
    const h = await checkAiHealth(cfg({ GROQ_API_KEY: '' }), f.fetchImpl, createAiHealthTracker(), { enableLogging: false });
    expect(h.providers).toEqual([
      { name: 'gemini', label: 'Google Gemini', configured: true, available: true },
      { name: 'groq', label: 'Groq', configured: false, available: false },
    ]);
    expect(f.names()).toEqual(['gemini']);
  });

  it('a successful extraction updates that provider\'s health without a new probe', async () => {
    const f = fakeFetch({ gemini: 503, groq: 'ok' });
    const tracker = createAiHealthTracker();
    await runVerifiedAiExtraction(TEXT, cfg(), f.fetchImpl, tracker, { enableLogging: false });
    const n = f.calls.length;
    const h = await checkAiHealth(cfg(), f.fetchImpl, tracker, { enableLogging: false });
    expect(h.provider).toBe('groq');
    expect(f.calls.length).toBe(n);
  });
});

describe('consent notice wording', () => {
  it('names every configured provider', () => {
    expect(providerList(['gemini'])).toBe('Google Gemini');
    expect(providerList(['gemini', 'groq'])).toBe('Google Gemini or Groq');
    expect(providerList([])).toBe('');
  });
});
