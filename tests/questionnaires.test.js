import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { createApp, maskLogPath } from '../server/app.js';
import { createMemoryQuestionnaireStore } from '../server/questionnaireStore.js';
import { defineQuestionnaireApiSuite, makeQnConfig, SAMPLE_QUESTIONS } from './helpers/questionnaireApiSuite.js';

defineQuestionnaireApiSuite('in-memory store', async () => ({ store: createMemoryQuestionnaireStore() }));

const appWith = (store, extra = {}) =>
  createApp({ config: makeQnConfig(), pool: null, questionnaireStore: store, enableLogging: false, serveStatic: false, ...extra }).app;

describe('Questionnaire API: database down / not configured', () => {
  it('with no database every questionnaire route answers 503 and the rest of the API still works', async () => {
    const app = appWith(null);
    const health = await request(app).get('/api/health');
    expect(health.status).toBe(200);
    expect(health.body.questionnaires).toEqual({ available: false, reason: 'DATABASE_URL not configured' });
    const token = 'A'.repeat(43);
    for (const res of [
      await request(app).post('/api/questionnaires').send({ title: 'T', questions: SAMPLE_QUESTIONS }),
      await request(app).get(`/api/q/${token}`),
      await request(app).post(`/api/q/${token}/answers`).send({ answers: [] }),
      await request(app).get(`/api/owner/${token}`),
      await request(app).delete(`/api/owner/${token}`),
    ]) {
      expect(res.status).toBe(503);
      expect(res.body.code).toBe('DB_UNAVAILABLE');
    }
    // Extraction still answers (503 only because AI is off in tests, not because of the DB).
    expect((await request(app).post('/api/extract').send({ text: 'Build a site.' })).body.code).not.toBe('DB_UNAVAILABLE');
  });

  it('when the database goes down mid-way: health says so, the client and owner get a clear 503', async () => {
    const store = createMemoryQuestionnaireStore();
    const app = appWith(store);
    const { clientToken, ownerToken } = (
      await request(app).post('/api/questionnaires').send({ title: 'T', questions: SAMPLE_QUESTIONS })
    ).body;
    store.setFailing(true);
    expect((await request(app).get('/api/health')).body.questionnaires.available).toBe(false);
    const page = await request(app).get(`/api/q/${clientToken}`);
    expect(page.status).toBe(503);
    expect(page.body.error).toMatch(/database cannot be reached/);
    expect((await request(app).post(`/api/q/${clientToken}/answers`).send({ answers: [{ id: 'q1', answer: 'x' }] })).status).toBe(503);
    expect((await request(app).get(`/api/owner/${ownerToken}`)).status).toBe(503);
    expect((await request(app).post('/api/questionnaires').send({ title: 'T', questions: SAMPLE_QUESTIONS })).status).toBe(503);
    store.setFailing(false);
    expect((await request(app).get(`/api/q/${clientToken}`)).status).toBe(200);
  });

  it('reports a missing migration 002 as 503 "not set up yet"', async () => {
    const store = createMemoryQuestionnaireStore();
    store.create = async () => {
      throw Object.assign(new Error('relation "questionnaires" does not exist'), { code: '42P01' });
    };
    const res = await request(appWith(store)).post('/api/questionnaires').send({ title: 'T', questions: SAMPLE_QUESTIONS });
    expect(res.status).toBe(503);
    expect(res.body.error).toMatch(/not set up/);
  });
});

describe('Questionnaire privacy: logs, pages, robots', () => {
  afterEach(() => vi.restoreAllMocks());

  it('masks tokens in logged paths', () => {
    const t = 'abcDEF123_-abcDEF123_-abcDEF123_-abcDEF1234';
    expect(maskLogPath(`/api/q/${t}`)).toBe('/api/q/:token');
    expect(maskLogPath(`/api/q/${t}/answers`)).toBe('/api/q/:token/answers');
    expect(maskLogPath(`/api/owner/${t}/reopen`)).toBe('/api/owner/:token/reopen');
    expect(maskLogPath(`/q/${t}`)).toBe('/q/:token');
    expect(maskLogPath(`/owner/${t}`)).toBe('/owner/:token');
    expect(maskLogPath(`/api/briefs/${t}`)).toBe('/api/briefs/:token');
    expect(maskLogPath('/api/health')).toBe('/api/health');
  });

  it('never logs tokens, titles, questions or answers', async () => {
    const lines = [];
    vi.spyOn(console, 'log').mockImplementation((...a) => lines.push(a.join(' ')));
    vi.spyOn(console, 'warn').mockImplementation((...a) => lines.push(a.join(' ')));
    vi.spyOn(console, 'error').mockImplementation((...a) => lines.push(a.join(' ')));
    const app = createApp({ config: makeQnConfig(), pool: null, questionnaireStore: createMemoryQuestionnaireStore(), enableLogging: true, serveStatic: false }).app;
    const created = await request(app).post('/api/questionnaires').send({ title: 'Secret project title', questions: [{ text: 'Secret question text?' }] });
    const { clientToken, ownerToken } = created.body;
    await request(app).get(`/api/q/${clientToken}`);
    await request(app).post(`/api/q/${clientToken}/answers`).send({ answers: [{ id: 'q1', answer: 'Secret answer 12345' }] });
    await request(app).get(`/api/owner/${ownerToken}`);
    const log = lines.join('\n');
    expect(lines.length).toBeGreaterThanOrEqual(4);
    for (const secret of [clientToken, ownerToken, 'Secret project title', 'Secret question text', 'Secret answer 12345']) {
      expect(log).not.toContain(secret);
    }
    expect(log).toContain('/api/q/:token/answers');
  });

  it('serves /q/:token and /owner/:token pages with noindex, no-store and no-referrer headers, and no cookies', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'briefready-dist-'));
    fs.writeFileSync(path.join(dir, 'index.html'), '<!doctype html><title>BriefReady</title>');
    const app = createApp({ config: makeQnConfig(), pool: null, questionnaireStore: null, enableLogging: false, staticDir: dir }).app;
    const token = 'B'.repeat(43);
    for (const p of [`/q/${token}`, `/owner/${token}`]) {
      const res = await request(app).get(p);
      expect(res.status).toBe(200);
      expect(res.headers['x-robots-tag']).toBe('noindex, nofollow, noarchive');
      expect(res.headers['cache-control']).toBe('no-store');
      expect(res.headers['referrer-policy']).toBe('no-referrer');
      expect(res.headers['set-cookie']).toBeUndefined();
    }
    const home = await request(app).get('/');
    expect(home.headers['x-robots-tag']).toBeUndefined();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('robots.txt disallows the questionnaire and owner pages', () => {
    const robots = fs.readFileSync(path.resolve(__dirname, '../public/robots.txt'), 'utf8');
    expect(robots).toMatch(/^Disallow: \/q\/$/m);
    expect(robots).toMatch(/^Disallow: \/owner\/$/m);
    expect(robots).toMatch(/^Disallow: \/api\/$/m);
  });
});
