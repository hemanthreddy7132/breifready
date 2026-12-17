/**
 * Supertest suite for the questionnaire API, run against any store implementation:
 *   tests/questionnaires.test.js     in-memory store (always)
 *   tests/questionnaires.pg.test.js  real PostgreSQL via TEST_DATABASE_URL (when set)
 */
import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../../server/app.js';
import { loadConfig } from '../../server/config.js';
import { hashQuestionnaireToken } from '../../server/questionnaires.js';
import { QUESTIONNAIRE_LIMITS } from '../../src/engine/questionnaireLimits.js';

const DAY = 86_400_000;

export function makeQnConfig(overrides = {}) {
  return loadConfig({
    NODE_ENV: 'test',
    ALLOWED_ORIGINS: 'http://localhost:5173',
    JSON_BODY_LIMIT: '100kb',
    RATE_LIMIT_GENERAL_MAX: '10000',
    GEMINI_API_KEY: '',
    GROQ_API_KEY: '',
    QN_CREATE_PER_IP: '1000',
    QN_CREATE_GLOBAL: '1000',
    QN_SUBMIT_PER_IP: '1000',
    QN_SUBMIT_GLOBAL: '1000',
    ...overrides,
  });
}

export const SAMPLE_QUESTIONS = [
  { text: 'What is your budget for this project?', decisionKey: 'budget' },
  { text: 'When do you need the site to go live?', decisionKey: 'deadline' },
  { text: 'Anything else we should know?' },
];

/**
 * @param {string} label
 * @param {() => Promise<{store: object, cleanup?: () => Promise<void>}>} makeStore
 */
export function defineQuestionnaireApiSuite(label, makeStore) {
  const build = async ({ config = {}, nowShift = 0 } = {}) => {
    const { store } = await makeStore();
    const make = (shift) =>
      createApp({
        config: makeQnConfig(config),
        pool: null,
        questionnaireStore: store,
        enableLogging: false,
        serveStatic: false,
        now: () => Date.now() + shift,
      }).app;
    return { store, app: make(nowShift), appAt: make };
  };

  const create = (app, body = {}) =>
    request(app)
      .post('/api/questionnaires')
      .send({ title: 'Questions about your online store', note: 'Thanks for your time!', questions: SAMPLE_QUESTIONS, ...body });

  const answer = (app, token, answers, extra = {}) => request(app).post(`/api/q/${token}/answers`).send({ answers, ...extra });

  describe(`Questionnaire API (${label})`, () => {
    it('creates a questionnaire: two different 32-byte tokens, only their SHA-256 hashes stored, 7-day default expiry', async () => {
      const { app, store } = await build();
      const res = await create(app);
      expect(res.status).toBe(201);
      const { clientToken, ownerToken, clientPath, ownerPath, expiresAt, questionCount } = res.body;
      expect(clientToken).toMatch(/^[A-Za-z0-9_-]{43}$/);
      expect(ownerToken).toMatch(/^[A-Za-z0-9_-]{43}$/);
      expect(Buffer.from(clientToken, 'base64url')).toHaveLength(32);
      expect(clientToken).not.toBe(ownerToken);
      expect(clientPath).toBe(`/q/${clientToken}`);
      expect(ownerPath).toBe(`/owner/${ownerToken}`);
      expect(questionCount).toBe(3);
      expect(Math.abs(Date.parse(expiresAt) - (Date.now() + 7 * DAY))).toBeLessThan(60_000);
      expect(res.headers['set-cookie']).toBeUndefined();
      expect(res.headers['cache-control']).toBe('no-store');

      const row = await store.findByOwnerHash(hashQuestionnaireToken(ownerToken));
      expect(Buffer.compare(row.clientHash, hashQuestionnaireToken(clientToken))).toBe(0);
      expect(JSON.stringify(row)).not.toContain(clientToken);
      expect(JSON.stringify(row)).not.toContain(ownerToken);
      expect(row.questions.map((q) => q.id)).toEqual(['q1', 'q2', 'q3']);
    });

    it('accepts each allowed expiry (1, 3, 7, 14 days) and rejects others', async () => {
      const { app } = await build();
      for (const days of QUESTIONNAIRE_LIMITS.expiryDays) {
        const res = await create(app, { expiresInDays: days });
        expect(res.status).toBe(201);
        expect(Math.abs(Date.parse(res.body.expiresAt) - (Date.now() + days * DAY))).toBeLessThan(60_000);
      }
      for (const bad of [0, 2, 30, '7', null]) {
        const res = await create(app, { expiresInDays: bad });
        expect(res.status).toBe(400);
        expect(res.body.code).toBe('INVALID_EXPIRY');
      }
    });

    it('validates every field with clear errors', async () => {
      const { app } = await build();
      const cases = [
        [{ title: '' }, 'INVALID_TITLE'],
        [{ title: 42 }, 'INVALID_TITLE'],
        [{ title: 'x'.repeat(121) }, 'TITLE_TOO_LONG'],
        [{ note: 'x'.repeat(1001) }, 'NOTE_TOO_LONG'],
        [{ note: 5 }, 'INVALID_NOTE'],
        [{ questions: [] }, 'INVALID_QUESTIONS'],
        [{ questions: 'budget?' }, 'INVALID_QUESTIONS'],
        [{ questions: [{ text: '   ' }] }, 'INVALID_QUESTIONS'],
        [{ questions: [{ text: 'x'.repeat(501) }] }, 'QUESTION_TOO_LONG'],
        [{ questions: Array.from({ length: 31 }, (_, i) => ({ text: `Question ${i}?` })) }, 'TOO_MANY_QUESTIONS'],
        [{ questions: [{ text: 'Budget?', decisionKey: 'salary' }] }, 'INVALID_QUESTIONS'],
      ];
      for (const [body, code] of cases) {
        const res = await create(app, body);
        expect(res.status, JSON.stringify(body).slice(0, 60)).toBe(400);
        expect(res.body.code).toBe(code);
      }
      const notObject = await request(app).post('/api/questionnaires').send([1, 2]);
      expect(notObject.status).toBe(400);
      expect(notObject.body.code).toBe('INVALID_BODY');
    });

    it('rejects an oversized create body with 413', async () => {
      const { app } = await build({ config: { JSON_BODY_LIMIT: '10kb' } });
      const res = await create(app, { note: 'x'.repeat(20_000) });
      expect(res.status).toBe(413);
      expect(res.body.code).toBe('PAYLOAD_TOO_LARGE');
    });

    it('client view returns only the title, note and question texts, with noindex and no-store headers', async () => {
      const { app } = await build();
      const { clientToken } = (await create(app)).body;
      const res = await request(app).get(`/api/q/${clientToken}`);
      expect(res.status).toBe(200);
      expect(Object.keys(res.body).sort()).toEqual(['expiresAt', 'limits', 'note', 'questions', 'retentionDays', 'title']);
      expect(res.body.retentionDays).toBe(7);
      expect(res.body.questions).toEqual([
        { id: 'q1', text: SAMPLE_QUESTIONS[0].text },
        { id: 'q2', text: SAMPLE_QUESTIONS[1].text },
        { id: 'q3', text: SAMPLE_QUESTIONS[2].text },
      ]);
      expect(JSON.stringify(res.body)).not.toContain('decisionKey');
      expect(res.body.limits.answerMax).toBe(QUESTIONNAIRE_LIMITS.answerMax);
      expect(res.headers['x-robots-tag']).toBe('noindex, nofollow, noarchive');
      expect(res.headers['cache-control']).toBe('no-store');
      expect(res.headers['referrer-policy']).toBe('no-referrer');
      expect(res.headers['set-cookie']).toBeUndefined();
    });

    it('token guessing gets the same generic 404 (random, malformed, owner token as client token and vice versa)', async () => {
      const { app } = await build();
      const { clientToken, ownerToken } = (await create(app)).body;
      const random = crypto.randomBytes(32).toString('base64url');
      const probes = [
        request(app).get(`/api/q/${random}`),
        request(app).get('/api/q/abc'),
        request(app).get(`/api/q/${clientToken}x`),
        request(app).get(`/api/q/${ownerToken}`),
        request(app).get(`/api/owner/${clientToken}`),
        request(app).get(`/api/owner/${random}`),
        request(app).post(`/api/q/${random}/answers`).send({ answers: [{ id: 'q1', answer: 'hi' }] }),
        request(app).post(`/api/owner/${random}/revoke`),
        request(app).delete(`/api/owner/${random}`),
      ];
      const bodies = new Set();
      for (const res of await Promise.all(probes)) {
        expect(res.status).toBe(404);
        bodies.add(JSON.stringify(res.body));
      }
      expect(bodies.size).toBe(1);
      expect([...bodies][0]).toContain('NOT_FOUND');
    });

    it('submits once: answers stored in question order, then already-submitted for the page and a second submit', async () => {
      const { app } = await build();
      const { clientToken, ownerToken } = (await create(app)).body;
      const res = await answer(app, clientToken, [
        { id: 'q2', answer: 'Launch by July 1, 2026.' },
        { id: 'q1', answer: 'Budget is $8,000.' },
      ]);
      expect(res.status).toBe(201);
      expect(res.body.submitted).toBe(true);

      const owner = await request(app).get(`/api/owner/${ownerToken}`);
      expect(owner.body.status).toBe('answered');
      expect(owner.body.answers).toEqual([
        { id: 'q1', answer: 'Budget is $8,000.' },
        { id: 'q2', answer: 'Launch by July 1, 2026.' },
        { id: 'q3', answer: '' },
      ]);
      expect(owner.body.questions[0]).toEqual({ id: 'q1', text: SAMPLE_QUESTIONS[0].text, decisionKey: 'budget' });
      expect(owner.body.answeredAt).toBeTruthy();

      expect((await request(app).get(`/api/q/${clientToken}`)).status).toBe(409);
      const again = await answer(app, clientToken, [{ id: 'q1', answer: 'Actually $9,000.' }]);
      expect(again.status).toBe(409);
      expect(again.body.code).toBe('ALREADY_SUBMITTED');
      expect((await request(app).get(`/api/owner/${ownerToken}`)).body.answers[0].answer).toBe('Budget is $8,000.');
    });

    it('rejects an empty submission (nothing answered, or only whitespace)', async () => {
      const { app } = await build();
      const { clientToken } = (await create(app)).body;
      for (const answers of [[], [{ id: 'q1', answer: '' }], [{ id: 'q1', answer: '  \n ' }, { id: 'q2' }]]) {
        const res = await answer(app, clientToken, answers);
        expect(res.status).toBe(400);
        expect(res.body.code).toBe('EMPTY_SUBMISSION');
      }
      expect((await request(app).get(`/api/q/${clientToken}`)).status).toBe(200);
    });

    it('validates answers: unknown or repeated question, wrong type, oversized answer (413)', async () => {
      const { app } = await build();
      const { clientToken } = (await create(app)).body;
      const cases = [
        [{ answers: [{ id: 'q9', answer: 'x' }] }, 400, 'INVALID_ANSWERS'],
        [{ answers: [{ id: 'q1', answer: 'a' }, { id: 'q1', answer: 'b' }] }, 400, 'INVALID_ANSWERS'],
        [{ answers: [{ id: 'q1', answer: 42 }] }, 400, 'INVALID_ANSWERS'],
        [{ answers: 'Budget is 5k' }, 400, 'INVALID_ANSWERS'],
        [{ answers: [{ id: 'q1', answer: 'x'.repeat(QUESTIONNAIRE_LIMITS.answerMax + 1) }] }, 413, 'ANSWER_TOO_LONG'],
      ];
      for (const [body, status, code] of cases) {
        const res = await request(app).post(`/api/q/${clientToken}/answers`).send(body);
        expect(res.status).toBe(status);
        expect(res.body.code).toBe(code);
      }
      const fits = await answer(app, clientToken, [{ id: 'q1', answer: 'y'.repeat(QUESTIONNAIRE_LIMITS.answerMax) }]);
      expect(fits.status).toBe(201);
    });

    it('accepts the largest allowed submission (all answers at the limit) but 413s a body over the answers limit', async () => {
      const { app } = await build();
      const many = Array.from({ length: 30 }, (_, i) => ({ text: `Question ${i + 1}?` }));
      const { clientToken } = (await create(app, { questions: many })).body;
      const full = many.map((_, i) => ({ id: `q${i + 1}`, answer: 'é'.repeat(QUESTIONNAIRE_LIMITS.answerMax) }));
      expect((await answer(app, clientToken, full)).status).toBe(201);

      const { app: small } = await build({ config: { QN_ANSWERS_BODY_LIMIT: '1kb' } });
      const { clientToken: t2 } = (await create(small)).body;
      const res = await answer(small, t2, [{ id: 'q1', answer: 'x'.repeat(2000) }]);
      expect(res.status).toBe(413);
    });

    it('stores HTML in answers as plain text and returns it as JSON text, never as markup', async () => {
      const { app } = await build();
      const { clientToken, ownerToken } = (await create(app, { title: '<b>Store</b> questions' })).body;
      const html = '<script>alert(1)</script><img src=x onerror=alert(2)> Budget is $5,000.';
      expect((await answer(app, clientToken, [{ id: 'q1', answer: html }])).status).toBe(201);
      const owner = await request(app).get(`/api/owner/${ownerToken}`);
      expect(owner.headers['content-type']).toMatch(/application\/json/);
      expect(owner.body.answers[0].answer).toBe(html);
      expect(owner.body.title).toBe('<b>Store</b> questions');
    });

    it('cleans control characters and Windows line endings from answers', async () => {
      const { app } = await build();
      const { clientToken, ownerToken } = (await create(app)).body;
      expect((await answer(app, clientToken, [{ id: 'q3', answer: 'Line one\r\nLine\u0000 two\u0007' }])).status).toBe(201);
      expect((await request(app).get(`/api/owner/${ownerToken}`)).body.answers[2].answer).toBe('Line one\nLine two');
    });

    it('honeypot: a filled hidden field looks successful but stores nothing', async () => {
      const { app } = await build();
      const { clientToken, ownerToken } = (await create(app)).body;
      const res = await answer(app, clientToken, [{ id: 'q1', answer: 'cheap pills' }], { website: 'http://spam.example' });
      expect(res.status).toBe(201);
      const owner = await request(app).get(`/api/owner/${ownerToken}`);
      expect(owner.body.status).toBe('waiting');
      expect(owner.body.answers).toBeNull();
      expect((await request(app).get(`/api/q/${clientToken}`)).status).toBe(200);
    });

    it('double submit (two requests at once, e.g. a slow connection): exactly one is stored', async () => {
      const { app } = await build();
      const { clientToken, ownerToken } = (await create(app)).body;
      const results = await Promise.all([
        answer(app, clientToken, [{ id: 'q1', answer: 'First click: $8,000.' }]),
        answer(app, clientToken, [{ id: 'q1', answer: 'Second click: $8,000.' }]),
        answer(app, clientToken, [{ id: 'q1', answer: 'Third click: $8,000.' }]),
      ]);
      const statuses = results.map((r) => r.status).sort();
      expect(statuses).toEqual([201, 409, 409]);
      const owner = await request(app).get(`/api/owner/${ownerToken}`);
      expect(owner.body.status).toBe('answered');
    });

    it('expired: client page and submit get 410 EXPIRED; the owner can still read; reopen is refused', async () => {
      const { appAt } = await build();
      const past = appAt(-2 * DAY);
      const nowApp = appAt(0);
      const { clientToken, ownerToken } = (await create(past, { expiresInDays: 1 })).body;
      const page = await request(nowApp).get(`/api/q/${clientToken}`);
      expect(page.status).toBe(410);
      expect(page.body.code).toBe('EXPIRED');
      const submit = await answer(nowApp, clientToken, [{ id: 'q1', answer: '$5,000' }]);
      expect(submit.status).toBe(410);
      expect(submit.body.code).toBe('EXPIRED');
      const owner = await request(nowApp).get(`/api/owner/${ownerToken}`);
      expect(owner.status).toBe(200);
      expect(owner.body.status).toBe('expired');
      const reopen = await request(nowApp).post(`/api/owner/${ownerToken}/reopen`);
      expect(reopen.status).toBe(409);
      expect(reopen.body.code).toBe('NOT_REOPENABLE');
    });

    it('revoked: the client gets 410 REVOKED (page and submit); revoking twice is fine', async () => {
      const { app } = await build();
      const { clientToken, ownerToken } = (await create(app)).body;
      expect((await request(app).post(`/api/owner/${ownerToken}/revoke`)).body).toEqual({ revoked: true });
      expect((await request(app).post(`/api/owner/${ownerToken}/revoke`)).status).toBe(200);
      const page = await request(app).get(`/api/q/${clientToken}`);
      expect(page.status).toBe(410);
      expect(page.body.code).toBe('REVOKED');
      const submit = await answer(app, clientToken, [{ id: 'q1', answer: '$5,000' }]);
      expect(submit.status).toBe(410);
      expect(submit.body.code).toBe('REVOKED');
      expect((await request(app).get(`/api/owner/${ownerToken}`)).body.status).toBe('revoked');
      expect((await request(app).post(`/api/owner/${ownerToken}/reopen`)).status).toBe(409);
    });

    it('reopen: only after an answer; the client can then answer again and the owner sees the latest answers', async () => {
      const { app } = await build();
      const { clientToken, ownerToken } = (await create(app)).body;
      const early = await request(app).post(`/api/owner/${ownerToken}/reopen`);
      expect(early.status).toBe(409);
      expect(early.body.status).toBe('waiting');

      expect((await answer(app, clientToken, [{ id: 'q1', answer: 'Budget is $8,000.' }])).status).toBe(201);
      expect((await request(app).post(`/api/owner/${ownerToken}/reopen`)).body).toEqual({ reopened: true });
      expect((await request(app).get(`/api/q/${clientToken}`)).status).toBe(200);
      const owner1 = await request(app).get(`/api/owner/${ownerToken}`);
      expect(owner1.body.status).toBe('waiting');
      expect(owner1.body.reopenedCount).toBe(1);

      await new Promise((r) => setTimeout(r, 5));
      expect((await answer(app, clientToken, [{ id: 'q1', answer: 'Budget is $9,500.' }])).status).toBe(201);
      const owner2 = await request(app).get(`/api/owner/${ownerToken}`);
      expect(owner2.body.status).toBe('answered');
      expect(owner2.body.answers[0].answer).toBe('Budget is $9,500.');
    });

    it('delete: removes questionnaire and answers; the client (even mid-form) then gets the generic 404', async () => {
      const { app } = await build();
      const { clientToken, ownerToken } = (await create(app)).body;
      expect((await request(app).get(`/api/q/${clientToken}`)).status).toBe(200); // client opened the form
      expect((await request(app).delete(`/api/owner/${ownerToken}`)).body).toEqual({ deleted: true });
      const submit = await answer(app, clientToken, [{ id: 'q1', answer: 'Budget is $8,000.' }]);
      expect(submit.status).toBe(404);
      expect(submit.body.code).toBe('NOT_FOUND');
      expect((await request(app).get(`/api/owner/${ownerToken}`)).status).toBe(404);
      expect((await request(app).delete(`/api/owner/${ownerToken}`)).status).toBe(404);
    });

    it('cleanup removes questionnaires (and answers) expired longer than the retention period, keeps the rest', async () => {
      const { appAt, store } = await build();
      const longAgo = (await create(appAt(-20 * DAY), { expiresInDays: 1 })).body; // expired 19 days ago
      const recent = (await create(appAt(-2 * DAY), { expiresInDays: 1 })).body; // expired 1 day ago
      const live = (await create(appAt(0))).body;
      await answer(appAt(-20 * DAY), longAgo.clientToken, [{ id: 'q1', answer: '$1' }]).catch(() => {});

      const removed = await store.cleanupExpired(7);
      expect(removed).toBeGreaterThanOrEqual(1);
      const nowApp = appAt(0);
      expect((await request(nowApp).get(`/api/owner/${longAgo.ownerToken}`)).status).toBe(404);
      expect((await request(nowApp).get(`/api/owner/${recent.ownerToken}`)).body.status).toBe('expired');
      expect((await request(nowApp).get(`/api/owner/${live.ownerToken}`)).body.status).toBe('waiting');
    });

    it('rate limits: create per IP and globally', async () => {
      const { app } = await build({ config: { QN_CREATE_PER_IP: '2', QN_CREATE_GLOBAL: '3' } });
      const from = (ip) => create(app).set('X-Forwarded-For', ip);
      expect((await from('203.0.113.1')).status).toBe(201);
      expect((await from('203.0.113.1')).status).toBe(201);
      const perIp = await from('203.0.113.1');
      expect(perIp.status).toBe(429);
      expect(perIp.body.code).toBe('RATE_LIMITED');
      expect((await from('203.0.113.2')).status).toBe(201); // global count 3 reached
      const global = await from('203.0.113.3');
      expect(global.status).toBe(429);
      expect(global.body.error).toMatch(/busy/);
    });

    it('rate limits: submit per IP and globally', async () => {
      const { app } = await build({ config: { QN_SUBMIT_PER_IP: '2', QN_SUBMIT_GLOBAL: '3' } });
      const { clientToken } = (await create(app)).body;
      const from = (ip) => answer(app, clientToken, []).set('X-Forwarded-For', ip);
      expect((await from('198.51.100.1')).status).toBe(400);
      expect((await from('198.51.100.1')).status).toBe(400);
      expect((await from('198.51.100.1')).status).toBe(429);
      expect((await from('198.51.100.2')).status).toBe(400);
      const global = await from('198.51.100.3');
      expect(global.status).toBe(429);
    });
  });
}
