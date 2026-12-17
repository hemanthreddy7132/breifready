import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../server/app.js';
import { loadConfig, validateProductionEnv } from '../server/config.js';
import { cleanupExpiredBriefs, hashBriefToken } from '../server/db.js';

/**
 * Parameterized in-memory Postgres Pool adapter for testing `server/db.js`
 * queries end-to-end without requiring a local Docker/PostgreSQL daemon.
 */
function createFakePgPool({ failQueries = false } = {}) {
  const rows = [];
  let nextId = 1;

  return {
    rows,
    async query(sql, params = []) {
      if (failQueries) {
        const err = new Error('connect ECONNREFUSED 127.0.0.1:5432');
        err.code = 'ECONNREFUSED';
        throw err;
      }

      const normalized = sql.replace(/\s+/g, ' ').trim();

      if (normalized === 'SELECT 1') {
        return { rows: [{ '?column?': 1 }], rowCount: 1 };
      }

      // Migration 002 check used by /api/health (questionnaire tables present)
      if (normalized.startsWith("SELECT to_regclass('public.questionnaires')")) {
        return { rows: [{ t: 'questionnaires', a: 'questionnaire_answers' }], rowCount: 1 };
      }

      // Migration 004 check used by /api/health (cloud_projects table present)
      if (normalized.startsWith('SELECT 1 FROM cloud_projects LIMIT 1')) {
        return { rows: [], rowCount: 0 };
      }

      if (normalized.startsWith('INSERT INTO briefs')) {
        // Migration 003: only the SHA-256 hash of the token is written.
        if (!normalized.startsWith('INSERT INTO briefs (token_hash,')) throw new Error('briefs insert must write token_hash only');
        const [tokenHash, briefJson, checklistJson, questionsJson, originalRequest, expiresAt] = params;
        const row = {
          id: nextId++,
          token: null,
          token_hash: tokenHash,
          brief_json: JSON.parse(briefJson),
          checklist_json: JSON.parse(checklistJson),
          questions_json: JSON.parse(questionsJson),
          original_request: originalRequest,
          created_at: new Date().toISOString(),
          expires_at: expiresAt,
        };
        rows.push(row);
        return { rows: [row], rowCount: 1 };
      }

      if (normalized.startsWith('SELECT id, token_hash, brief_json')) {
        const [hash] = params;
        const now = Date.now();
        const found = rows.find(
          (r) => Buffer.isBuffer(hash) && r.token_hash.equals(hash) && new Date(r.expires_at).getTime() > now
        );
        return { rows: found ? [found] : [], rowCount: found ? 1 : 0 };
      }

      if (normalized.startsWith('DELETE FROM briefs WHERE token_hash = $1')) {
        const [hash] = params;
        const idx = rows.findIndex((r) => Buffer.isBuffer(hash) && r.token_hash.equals(hash));
        if (idx === -1) return { rows: [], rowCount: 0 };
        const [removed] = rows.splice(idx, 1);
        return { rows: [{ id: removed.id }], rowCount: 1 };
      }

      if (normalized.startsWith('DELETE FROM briefs WHERE expires_at <= NOW()')) {
        const now = Date.now();
        let removed = 0;
        for (let i = rows.length - 1; i >= 0; i -= 1) {
          if (new Date(rows[i].expires_at).getTime() <= now) {
            rows.splice(i, 1);
            removed += 1;
          }
        }
        return { rows: [], rowCount: removed };
      }

      throw new Error(`Unexpected SQL in test pool: ${normalized}`);
    },
  };
}

function makeTestConfig(overrides = {}) {
  return loadConfig({
    ALLOWED_ORIGINS: 'http://localhost:5173',
    JSON_BODY_LIMIT: '10kb',
    MAX_REQUEST_CHARS: '500',
    AI_TIMEOUT_MS: '250',
    RATE_LIMIT_WINDOW_MS: '60000',
    RATE_LIMIT_GENERAL_MAX: '100',
    RATE_LIMIT_EXTRACT_MAX: '20',
    GEMINI_API_KEY: '',
    GROQ_API_KEY: '',
    AI_PROVIDERS: 'gemini',
    ...overrides,
  });
}

describe('BriefReady Backend API (Supertest)', () => {
  it('GET /api/health reports status, version, database, and AI availability after live probe', async () => {
    const pool = createFakePgPool();
    const okAiFetch = async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        candidates: [{ content: { parts: [{ text: '{"proposals":[]}' }] } }],
      }),
    });
    const { app } = createApp({
      config: makeTestConfig({ GEMINI_API_KEY: 'test-gemini-key' }),
      pool,
      fetchImpl: okAiFetch,
      enableLogging: false,
    });

    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.headers['x-content-type-options']).toBe('nosniff'); // helmet
    expect(res.body).toEqual({
      status: 'ok',
      version: '1.0.0',
      database: { available: true },
      ai: { configured: true, available: true, provider: 'gemini', providers: [{ name: 'gemini', label: 'Google Gemini', configured: true, available: true }] },
      questionnaires: { available: true },
      cloudProjects: { available: true },
    });
  });

  it('GET /api/health reports ai.configured=true and ai.available=false when live AI probe fails', async () => {
    const downPool = createFakePgPool({ failQueries: true });
    const failingAiFetch = async () => ({ ok: false, status: 404, json: async () => ({}) });
    const { app } = createApp({
      config: makeTestConfig({ GEMINI_API_KEY: 'test-gemini-key' }),
      pool: downPool,
      fetchImpl: failingAiFetch,
      enableLogging: false,
    });

    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.database.available).toBe(false);
    expect(res.body.ai).toEqual({
      configured: true,
      available: false,
      provider: 'gemini',
      reason: 'AI_UPSTREAM_ERROR',
      providers: [{ name: 'gemini', label: 'Google Gemini', configured: true, available: false, reason: 'AI_UPSTREAM_ERROR' }],
    });
  });

  it('GET /api/health reports ai.configured=false and ai.available=false when unconfigured', async () => {
    const downPool = createFakePgPool({ failQueries: true });
    const { app } = createApp({
      config: makeTestConfig(),
      pool: downPool,
      enableLogging: false,
    });

    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.database.available).toBe(false);
    expect(res.body.ai).toEqual({ configured: false, available: false, provider: null, providers: [{ name: 'gemini', label: 'Google Gemini', configured: false, available: false }] });
  });

  it('allows localhost on any port in development/preview while rejecting unknown origins', async () => {
    const { app } = createApp({
      config: makeTestConfig({ NODE_ENV: 'development', ALLOWED_ORIGINS: 'http://localhost:5173' }),
      enableLogging: false,
    });

    const devLocalhost = await request(app)
      .get('/api/health')
      .set('Origin', 'http://localhost:4188');
    expect(devLocalhost.status).toBe(200);
    expect(devLocalhost.headers['access-control-allow-origin']).toBe('http://localhost:4188');

    const devLoopback = await request(app)
      .get('/api/health')
      .set('Origin', 'http://127.0.0.1:9999');
    expect(devLoopback.status).toBe(200);
    expect(devLoopback.headers['access-control-allow-origin']).toBe('http://127.0.0.1:9999');

    const blockedRes = await request(app)
      .get('/api/health')
      .set('Origin', 'https://evil.example.com');
    expect(blockedRes.status).toBe(403);
    expect(blockedRes.body.code).toBe('CORS_FORBIDDEN');
  });

  it('enforces strict ALLOWED_ORIGINS in production (rejects unlisted localhost ports)', async () => {
    const { app } = createApp({
      config: makeTestConfig({
        NODE_ENV: 'production',
        ALLOWED_ORIGINS: 'https://briefready.example.com',
      }),
      enableLogging: false,
    });

    const prodAllowed = await request(app)
      .get('/api/health')
      .set('Origin', 'https://briefready.example.com');
    expect(prodAllowed.status).toBe(200);
    expect(prodAllowed.headers['access-control-allow-origin']).toBe('https://briefready.example.com');

    const prodBlockedLocalhost = await request(app)
      .get('/api/health')
      .set('Origin', 'http://127.0.0.1:4188');
    expect(prodBlockedLocalhost.status).toBe(403);
    expect(prodBlockedLocalhost.body.code).toBe('CORS_FORBIDDEN');

    // Same-origin single-service request (matching Host + X-Forwarded-Proto) is always allowed
    const sameOriginRes = await request(app)
      .post('/api/extract')
      .set('Host', 'breifready-28cj.onrender.com')
      .set('X-Forwarded-Proto', 'https')
      .set('Origin', 'https://breifready-28cj.onrender.com')
      .send({ text: '' });
    expect(sameOriginRes.status).toBe(400); // Reaches validation instead of 403 CORS
  });

  it('rejects validation errors and oversized inputs with consistent { error, code }', async () => {
    const pool = createFakePgPool();
    const { app } = createApp({
      config: makeTestConfig({ JSON_BODY_LIMIT: '1kb', MAX_REQUEST_CHARS: '120' }),
      pool,
      enableLogging: false,
    });

    // Empty text
    const rEmpty = await request(app).post('/api/extract').send({ text: '   ' });
    expect(rEmpty.status).toBe(400);
    expect(rEmpty.body.code).toBe('EMPTY_TEXT');

    // Non-string text
    const rType = await request(app).post('/api/extract').send({ text: 12345 });
    expect(rType.status).toBe(400);
    expect(rType.body.code).toBe('INVALID_TEXT_TYPE');

    // Exceeds MAX_REQUEST_CHARS
    const rChars = await request(app)
      .post('/api/extract')
      .send({ text: 'x'.repeat(200) });
    expect(rChars.status).toBe(400);
    expect(rChars.body.code).toBe('INPUT_TOO_LARGE');

    // Exceeds JSON_BODY_LIMIT (1kb)
    const rBodyLimit = await request(app)
      .post('/api/extract')
      .send({ text: 'a'.repeat(2048) });
    expect(rBodyLimit.status).toBe(413);
    expect(rBodyLimit.body.code).toBe('PAYLOAD_TOO_LARGE');

    // Invalid save payload
    const rBadSave = await request(app)
      .post('/api/briefs')
      .send({ brief: [], checklist: [] });
    expect(rBadSave.status).toBe(400);
    expect(rBadSave.body.code).toBe('INVALID_BRIEF');

    // Invalid token format
    const rBadToken = await request(app).get('/api/briefs/too-short');
    expect(rBadToken.status).toBe(400);
    expect(rBadToken.body.code).toBe('INVALID_TOKEN');
  });

  it('enforces stricter rate limiting on /api/extract', async () => {
    const { app } = createApp({
      config: makeTestConfig({ RATE_LIMIT_EXTRACT_MAX: '2', RATE_LIMIT_GENERAL_MAX: '50' }),
      enableLogging: false,
    });

    await request(app).post('/api/extract').send({ text: 'Build a website' });
    await request(app).post('/api/extract').send({ text: 'Build a website' });
    const limited = await request(app).post('/api/extract').send({ text: 'Build a website' });

    expect(limited.status).toBe(429);
    expect(limited.body.code).toBe('RATE_LIMITED');
  });

  it('POST /api/extract succeeds, filters hallucinated quotes, and drops invalid items', async () => {
    const mockFetch = async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        candidates: [
          {
            content: {
              parts: [
                {
                  text: JSON.stringify({
                    proposals: [
                      {
                        label: 'Confirmed',
                        title: 'GDPR compliance',
                        quote: 'GDPR compliant',
                        note: 'Explicit requirement',
                        question: '',
                        priority: 'high',
                      },
                      {
                        label: 'Confirmed',
                        title: 'Hallucinated budget',
                        quote: '$99,000 budget',
                        note: 'Invented by model',
                        question: '',
                        priority: 'blocking',
                      },
                      {
                        label: 'Unclear',
                        title: 'Missing quote field',
                        quote: '',
                        note: 'Invalid structure',
                        question: 'Clarify?',
                        priority: 'medium',
                      },
                    ],
                  }),
                },
              ],
            },
          },
        ],
      }),
    });

    const { app } = createApp({
      config: makeTestConfig({ GEMINI_API_KEY: 'test-key' }),
      fetchImpl: mockFetch,
      enableLogging: false,
    });

    const res = await request(app)
      .post('/api/extract')
      .send({ text: 'Build a React website that is GDPR compliant.' });

    expect(res.status).toBe(200);
    expect(res.body.provider).toBe('gemini');
    expect(res.body.proposals).toHaveLength(1);
    expect(res.body.proposals[0].quote).toBe('GDPR compliant');
    expect(res.body.proposals[0].verified).toBe(true);
    expect(res.body.rejectedCount).toBe(2);
  });

  it('POST /api/extract handles timeout with 1 retry and returns 504 AI_TIMEOUT', async () => {
    let attempts = 0;
    const timingOutFetch = (_url, { signal }) =>
      new Promise((_resolve, reject) => {
        attempts += 1;
        signal.addEventListener('abort', () => {
          const err = new Error('Aborted');
          err.name = 'AbortError';
          reject(err);
        });
      });

    const { app } = createApp({
      config: makeTestConfig({ GEMINI_API_KEY: 'test-gemini', GEMINI_FALLBACK_MODEL: '', AI_TIMEOUT_MS: '200' }),
      fetchImpl: timingOutFetch,
      enableLogging: false,
    });

    const res = await request(app)
      .post('/api/extract')
      .send({ text: 'Build an online store.' });

    expect(attempts).toBe(2); // initial attempt + 1 retry
    expect(res.status).toBe(504);
    expect(res.body.code).toBe('AI_TIMEOUT');
    expect(res.body.kind).toBe('timeout');
  });

  it('POST /api/extract retries once on upstream error and succeeds if retry succeeds', async () => {
    let attempts = 0;
    const flakyFetch = async () => {
      attempts += 1;
      if (attempts === 1) {
        return { ok: false, status: 503, json: async () => ({}) };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      proposals: [
                        {
                          label: 'Confirmed',
                          title: 'HIPAA requirement',
                          quote: 'HIPAA',
                          note: 'Healthcare standard',
                          question: '',
                          priority: 'blocking',
                        },
                      ],
                    }),
                  },
                ],
              },
            },
          ],
        }),
      };
    };

    const { app } = createApp({
      config: makeTestConfig({ GEMINI_API_KEY: 'test-gemini', GEMINI_FALLBACK_MODEL: '' }),
      fetchImpl: flakyFetch,
      enableLogging: false,
    });

    const res = await request(app)
      .post('/api/extract')
      .send({ text: 'Clinic portal requiring HIPAA compliance.' });

    expect(attempts).toBe(2);
    expect(res.status).toBe(200);
    expect(res.body.proposals).toHaveLength(1);
  });

  it('POST /api/extract handles malformed model JSON cleanly', async () => {
    const badJsonFetch = async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        candidates: [{ content: { parts: [{ text: 'not valid json {{{' }] } }],
      }),
    });

    const { app } = createApp({
      config: makeTestConfig({ GEMINI_API_KEY: 'test-key' }),
      fetchImpl: badJsonFetch,
      enableLogging: false,
    });

    const res = await request(app)
      .post('/api/extract')
      .send({ text: 'Build a dashboard in React.' });

    expect(res.status).toBe(502);
    expect(res.body.code).toBe('AI_MALFORMED_JSON');
  });

  it('supports full Save / Load / Delete brief round trip and respects optional original request', async () => {
    const pool = createFakePgPool();
    const { app } = createApp({
      config: makeTestConfig(),
      pool,
      enableLogging: false,
    });

    const payloadWithoutOriginal = {
      brief: [{ key: 'deliverable', label: 'Deliverable', value: 'website', confirmed: true }],
      checklist: [{ id: 'c1', text: 'Build website', quote: 'website', done: false }],
      questions: [{ id: 'q1', question: 'What is your budget?', priority: 'blocking' }],
      includeOriginalRequest: false,
      originalRequest: 'Secret text that should NOT be saved',
    };

    const saveRes = await request(app).post('/api/briefs').send(payloadWithoutOriginal);
    expect(saveRes.status).toBe(201);
    expect(saveRes.body.token).toMatch(/^[A-Za-z0-9_-]{40,}$/);

    // Only the SHA-256 hash is stored; the token itself never reaches the database.
    expect(pool.rows[0].token).toBeNull();
    expect(pool.rows[0].token_hash).toEqual(hashBriefToken(saveRes.body.token));
    expect(JSON.stringify(pool.rows)).not.toContain(saveRes.body.token);

    const loadRes = await request(app).get(`/api/briefs/${saveRes.body.token}`);
    expect(loadRes.status).toBe(200);
    expect(loadRes.body.brief).toHaveLength(1);
    expect(loadRes.body.checklist).toHaveLength(1);
    expect(loadRes.body.originalRequest).toBeNull();

    // Save WITH original request opted in
    const saveOptInRes = await request(app)
      .post('/api/briefs')
      .send({
        ...payloadWithoutOriginal,
        includeOriginalRequest: true,
        originalRequest: 'Please build a website',
      });
    expect(saveOptInRes.status).toBe(201);
    const loadOptInRes = await request(app).get(`/api/briefs/${saveOptInRes.body.token}`);
    expect(loadOptInRes.status).toBe(200);
    expect(loadOptInRes.body.originalRequest).toBe('Please build a website');

    // Delete first brief
    const delRes = await request(app).delete(`/api/briefs/${saveRes.body.token}`);
    expect(delRes.status).toBe(200);
    expect(delRes.body.deleted).toBe(true);

    // Loading after delete returns 404
    const loadDeleted = await request(app).get(`/api/briefs/${saveRes.body.token}`);
    expect(loadDeleted.status).toBe(404);
    expect(loadDeleted.body.code).toBe('NOT_FOUND');
  });

  it('rejects expired briefs and purges them in cleanupExpiredBriefs', async () => {
    const pool = createFakePgPool();
    const { app } = createApp({
      config: makeTestConfig(),
      pool,
      enableLogging: false,
    });

    const saveRes = await request(app)
      .post('/api/briefs')
      .send({
        brief: [{ key: 'deliverable', label: 'Deliverable', value: 'website', confirmed: true }],
        checklist: [],
        includeOriginalRequest: false,
      });

    // Force record expiry into the past
    pool.rows[0].expires_at = new Date(Date.now() - 60_000).toISOString();

    const loadExpired = await request(app).get(`/api/briefs/${saveRes.body.token}`);
    expect(loadExpired.status).toBe(404);
    expect(loadExpired.body.code).toBe('NOT_FOUND');

    const purgedCount = await cleanupExpiredBriefs(pool);
    expect(purgedCount).toBe(1);
    expect(pool.rows).toHaveLength(0);
  });

  it('returns clear 503 DB_UNAVAILABLE when database is down', async () => {
    const downPool = createFakePgPool({ failQueries: true });
    const { app } = createApp({
      config: makeTestConfig(),
      pool: downPool,
      enableLogging: false,
    });

    const saveRes = await request(app)
      .post('/api/briefs')
      .send({
        brief: [{ key: 'deliverable', label: 'Deliverable', value: 'website', confirmed: true }],
        checklist: [],
      });
    expect(saveRes.status).toBe(503);
    expect(saveRes.body.code).toBe('DB_UNAVAILABLE');
    expect(saveRes.body.error.toLowerCase()).toContain('unavailable');

    const getRes = await request(app).get('/api/briefs/abcdefghijklmnopqrstuvwxyz0123456789');
    expect(getRes.status).toBe(503);
    expect(getRes.body.code).toBe('DB_UNAVAILABLE');
  });

  it('caches /api/health AI probe across repeated requests and enforces global daily AI cap', async () => {
    let probeCalls = 0;
    const mockFetch = async () => {
      probeCalls += 1;
      return {
        ok: true,
        status: 200,
        json: async () => ({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      proposals: [
                        {
                          label: 'Confirmed',
                          title: 'Constraint: SSL',
                          quote: 'SSL',
                          note: 'Explicit SSL requirement',
                          question: '',
                          priority: 'medium',
                        },
                      ],
                    }),
                  },
                ],
              },
            },
          ],
        }),
      };
    };

    const { app } = createApp({
      config: makeTestConfig({
        GEMINI_API_KEY: 'test-key',
        AI_HEALTH_TTL_MS: '600000',
        AI_DAILY_CAP: '2',
        RATE_LIMIT_EXTRACT_MAX: '50',
      }),
      fetchImpl: mockFetch,
      enableLogging: false,
    });

    // 5 consecutive /api/health calls should trigger only 1 upstream probe
    for (let i = 0; i < 5; i += 1) {
      const h = await request(app).get('/api/health');
      expect(h.status).toBe(200);
      expect(h.body.ai.available).toBe(true);
    }
    expect(probeCalls).toBe(1);

    // 2 /api/extract calls succeed (daily cap = 2)
    const ok1 = await request(app).post('/api/extract').send({ text: 'Website with SSL.' });
    expect(ok1.status).toBe(200);
    const ok2 = await request(app).post('/api/extract').send({ text: 'Website with SSL.' });
    expect(ok2.status).toBe(200);

    // 3rd call hits global daily cap
    const capped = await request(app).post('/api/extract').send({ text: 'Website with SSL.' });
    expect(capped.status).toBe(429);
    expect(capped.body.code).toBe('AI_DAILY_CAP_REACHED');
    expect(capped.body.error).toContain('AI limit reached, rule-based review still works');

    // Subsequent /api/health reports available: false without hitting upstream
    const afterCapHealth = await request(app).get('/api/health');
    expect(afterCapHealth.status).toBe(200);
    expect(afterCapHealth.body.ai.available).toBe(false);
    expect(afterCapHealth.body.ai.reason).toBe('AI_DAILY_CAP_REACHED');
  });

  it('serves static dist/ frontend with SPA fallback for non-API GET routes', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'briefready-dist-'));
    fs.writeFileSync(path.join(tmpDir, 'index.html'), '<!doctype html><html><body>BriefReady SPA</body></html>');

    try {
      const { app } = createApp({
        config: makeTestConfig(),
        staticDir: tmpDir,
        serveStatic: true,
        enableLogging: false,
      });

      const home = await request(app).get('/');
      expect(home.status).toBe(200);
      expect(home.text).toContain('BriefReady SPA');

      const spaRoute = await request(app).get('/saved/some-view');
      expect(spaRoute.status).toBe(200);
      expect(spaRoute.text).toContain('BriefReady SPA');

      const unknownApi = await request(app).get('/api/nonexistent');
      expect(unknownApi.status).toBe(404);
      expect(unknownApi.body.code).toBe('NOT_FOUND');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('validates required production env vars (DATABASE_URL required, GEMINI_API_KEY optional)', () => {
    const missingDb = validateProductionEnv(
      loadConfig({
        NODE_ENV: 'production',
        DATABASE_URL: '',
        ALLOWED_ORIGINS: 'https://briefready.onrender.com',
      })
    );
    expect(missingDb.ok).toBe(false);
    expect(missingDb.missing).toContain('DATABASE_URL');

    const validWithoutAiKey = validateProductionEnv(
      loadConfig({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgresql://user:pass@host:5432/db',
        ALLOWED_ORIGINS: 'https://briefready.onrender.com',
        GEMINI_API_KEY: '',
          })
    );
    expect(validWithoutAiKey.ok).toBe(true);
  });

  it('retries Gemini 503 after ~400ms delay, falls back to GEMINI_FALLBACK_MODEL, and succeeds', async () => {
    const callLog = [];
    const fallbackFetch = async (url) => {
      callLog.push({ url, time: Date.now() });
      if (url.includes('gemini-flash-lite-latest')) {
        return { ok: false, status: 503, json: async () => ({}) };
      }
      if (url.includes('gemini-flash-latest')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: JSON.stringify({
                        proposals: [
                          {
                            label: 'Confirmed',
                            title: 'SOC2 constraint',
                            quote: 'SOC2 Type II',
                            note: 'Security requirement',
                            question: '',
                            priority: 'high',
                          },
                        ],
                      }),
                    },
                  ],
                },
              },
            ],
          }),
        };
      }
      return { ok: false, status: 404, json: async () => ({}) };
    };

    const { app } = createApp({
      config: makeTestConfig({
        GEMINI_API_KEY: 'test-gemini',
        GEMINI_MODEL: 'gemini-flash-lite-latest',
        GEMINI_FALLBACK_MODEL: 'gemini-flash-latest',
      }),
      fetchImpl: fallbackFetch,
      enableLogging: false,
    });

    const res = await request(app)
      .post('/api/extract')
      .send({ text: 'Build a React dashboard with SOC2 Type II compliance.' });

    expect(res.status).toBe(200);
    expect(callLog).toHaveLength(3);
    expect(callLog[0].url).toContain('gemini-flash-lite-latest');
    expect(callLog[1].url).toContain('gemini-flash-lite-latest');
    expect(callLog[1].time - callLog[0].time).toBeGreaterThanOrEqual(350);
    expect(callLog[2].url).toContain('gemini-flash-latest');
    expect(res.body.proposals).toHaveLength(1);
    expect(res.body.proposals[0].quote).toBe('SOC2 Type II');
  });

  it('returns "AI unavailable, rule-based review still works." when primary, retry, and fallback all return 429/503', async () => {
    let calls = 0;
    const allBusyFetch = async () => {
      calls += 1;
      return { ok: false, status: calls === 1 ? 503 : 429, json: async () => ({}) };
    };

    const { app } = createApp({
      config: makeTestConfig({
        GEMINI_API_KEY: 'test-gemini',
        GEMINI_MODEL: 'gemini-flash-lite-latest',
        GEMINI_FALLBACK_MODEL: 'gemini-flash-latest',
      }),
      fetchImpl: allBusyFetch,
      enableLogging: false,
    });

    const res = await request(app)
      .post('/api/extract')
      .send({ text: 'Build a React website.' });

    expect(calls).toBe(3);
    expect(res.status).toBe(503);
    expect(res.body.code).toBe('AI_UPSTREAM_ERROR');
    expect(res.body.error).toBe('AI unavailable, rule-based review still works.');
    expect(res.body.kind).toBe('rate-limited'); // the last attempt was a 429
  });

  it('labels each AI failure with a kind the UI can explain in one line', async () => {
    const run = async (fetchImpl, extra = {}) => {
      const { app } = createApp({
        config: makeTestConfig({ GEMINI_API_KEY: 'test-gemini', GEMINI_FALLBACK_MODEL: '', ...extra }),
        fetchImpl,
        enableLogging: false,
      });
      return request(app).post('/api/extract').send({ text: 'Build a React website.' });
    };
    const busy = await run(async () => ({ ok: false, status: 503, json: async () => ({}) }));
    expect([busy.status, busy.body.kind]).toEqual([503, 'busy']);
    const limited = await run(async () => ({ ok: false, status: 429, json: async () => ({}) }));
    expect([limited.status, limited.body.kind]).toEqual([503, 'rate-limited']);
    const badJson = await run(async () => ({ ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: '{"proposals": oops' }] } }] }) }));
    expect([badJson.status, badJson.body.code, badJson.body.kind]).toEqual([502, 'AI_MALFORMED_JSON', 'bad-json']);
    const notJsonAtAll = await run(async () => ({ ok: true, status: 200, json: async () => { throw new SyntaxError('Unexpected token <'); } }));
    expect([notJsonAtAll.status, notJsonAtAll.body.kind]).toEqual([502, 'bad-json']);
    const network = await run(async () => { throw new TypeError('fetch failed'); });
    expect([network.status, network.body.kind]).toEqual([502, 'unavailable']);
  });

  it('per-IP AI limit and the daily quota both report a kind', async () => {
    const okFetch = async () => ({ ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: '{"proposals":[]}' }] } }] }) });
    const { app } = createApp({ config: makeTestConfig({ GEMINI_API_KEY: 'test-gemini', AI_DAILY_CAP: '1' }), fetchImpl: okFetch, enableLogging: false });
    expect((await request(app).post('/api/extract').send({ text: 'Build a site.' })).status).toBe(200);
    const capped = await request(app).post('/api/extract').send({ text: 'Build a site.' });
    expect([capped.status, capped.body.code, capped.body.kind]).toEqual([429, 'AI_DAILY_CAP_REACHED', 'quota']);

    const { app: limitedApp } = createApp({ config: makeTestConfig({ GEMINI_API_KEY: 'test-gemini', RATE_LIMIT_EXTRACT_MAX: '1' }), fetchImpl: okFetch, enableLogging: false });
    await request(limitedApp).post('/api/extract').send({ text: 'Build a site.' });
    const limited = await request(limitedApp).post('/api/extract').send({ text: 'Build a site.' });
    expect([limited.status, limited.body.code, limited.body.kind]).toEqual([429, 'RATE_LIMITED', 'rate-limited']);
  });

  it('an OpenAI key alone does not enable AI (Gemini is the only provider)', async () => {
    const { app } = createApp({ config: makeTestConfig({ OPENAI_API_KEY: 'sk-test' }), enableLogging: false });
    const health = await request(app).get('/api/health');
    expect(health.body.ai).toEqual({ configured: false, available: false, provider: null, providers: [{ name: 'gemini', label: 'Google Gemini', configured: false, available: false }] });
    const res = await request(app).post('/api/extract').send({ text: 'Build a site.' });
    expect([res.status, res.body.code, res.body.kind]).toEqual([503, 'AI_UNAVAILABLE', 'not-configured']);
  });

  it('POST /api/extract rejects AI Confirmed items that are negated, questioned, hedged, or hypothetical', async () => {
    const reqText =
      'Build a React website. We do not need Stripe checkout. Do you provide hosting? Maybe around $5,000. If we add a mobile app later, how much? Must support SSO.';
    const mockFetch = async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        candidates: [
          {
            content: {
              parts: [
                {
                  text: JSON.stringify({
                    proposals: [
                      { label: 'Confirmed', title: 'Stripe', quote: 'Stripe checkout', note: 'Negated', priority: 'high' },
                      { label: 'Confirmed', title: 'Hosting', quote: 'provide hosting', note: 'Question', priority: 'medium', decisionKey: 'hostingDomain' },
                      { label: 'Confirmed', title: 'Budget', quote: '$5,000', note: 'Hedged', priority: 'high', decisionKey: 'budget' },
                      { label: 'Confirmed', title: 'Mobile', quote: 'a mobile app', note: 'Hypothetical', priority: 'high', decisionKey: 'platform' },
                      { label: 'Confirmed', title: 'SSO support', quote: 'support SSO', note: 'Explicitly required', priority: 'high' },
                    ],
                  }),
                },
              ],
            },
          },
        ],
      }),
    });

    const { app } = createApp({
      config: makeTestConfig({ GEMINI_API_KEY: 'test-gemini' }),
      fetchImpl: mockFetch,
      enableLogging: false,
    });

    const res = await request(app).post('/api/extract').send({ text: reqText });
    expect(res.status).toBe(200);
    expect(res.body.proposals).toHaveLength(1);
    expect(res.body.proposals[0].title).toBe('SSO support');
    expect(res.body.proposals[0].quote).toBe('support SSO');
    expect(res.body.rejectedCount).toBe(4);
  });

  it('POST /api/briefs enforces write rate limiting without breaking normal usage', async () => {
    const pool = createFakePgPool();
    const { app } = createApp({
      config: makeTestConfig({
        BRIEF_WRITE_WINDOW_MS: '60000',
        BRIEF_WRITE_PER_IP: '2',
        BRIEF_WRITE_GLOBAL: '10',
      }),
      pool,
      enableLogging: false,
    });

    const payload = {
      brief: [{ key: 'deliverable', label: 'Deliverable', value: 'website', confirmed: true }],
      checklist: [{ id: 'c1', text: 'Deliverable: Website', quote: 'website', done: false }],
      questions: [],
      includeOriginalRequest: false,
    };

    const r1 = await request(app).post('/api/briefs').send(payload);
    const r2 = await request(app).post('/api/briefs').send(payload);
    const r3 = await request(app).post('/api/briefs').send(payload);

    expect(r1.status).toBe(201);
    expect(r2.status).toBe(201);
    expect(r3.status).toBe(429);
    expect(r3.body.code).toBe('RATE_LIMITED');
  });
});
