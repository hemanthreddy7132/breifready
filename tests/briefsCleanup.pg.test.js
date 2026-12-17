/**
 * The 30-day expiry of saved briefs, against a REAL PostgreSQL row.
 *
 *   TEST_DATABASE_URL=postgres://... npm run test:pg
 *
 * Skipped without TEST_DATABASE_URL; refuses a TEST_DATABASE_URL equal to DATABASE_URL.
 * Postgres's clock cannot be moved, so "30 days pass" is done by moving the row's own timestamps
 * back in time by the same amount, which is exactly what the cleanup compares (expires_at <= NOW()).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { cleanupExpiredBriefs, createPool, hashBriefToken, runMigrations } from '../server/db.js';
import { createApp } from '../server/app.js';
import { loadConfig } from '../server/config.js';
import { safeTestDatabaseUrl } from './helpers/testDb.js';

const TEST_URL = safeTestDatabaseUrl();
const pool = TEST_URL ? createPool(TEST_URL) : null;

const PAYLOAD = {
  brief: [{ key: 'deliverable', label: 'Deliverable', value: 'website', confirmed: true }],
  checklist: [{ id: 'c1', text: 'Build website', quote: 'website', done: false }],
  questions: [{ id: 'q1', question: 'What is your budget?', priority: 'blocking' }],
  includeOriginalRequest: true,
  originalRequest: 'We need a website.',
};

/** Moves a row's timestamps back by `interval`, i.e. that much time has passed for it. */
const age = (token, interval) =>
  pool.query(`UPDATE briefs SET created_at = created_at - $2::interval, expires_at = expires_at - $2::interval WHERE token_hash = $1`, [hashBriefToken(token), interval]);
const exists = async (token) => (await pool.query('SELECT 1 FROM briefs WHERE token_hash = $1', [hashBriefToken(token)])).rowCount === 1;

describe.skipIf(!TEST_URL)('PostgreSQL: 30-day brief expiry and cleanup', () => {
  let app;
  beforeAll(async () => {
    await runMigrations(pool);
    await pool.query('DELETE FROM briefs');
    const config = loadConfig({ NODE_ENV: 'test', DATABASE_URL: '', GEMINI_API_KEY: '', GROQ_API_KEY: '', ALLOWED_ORIGINS: '', BRIEF_TTL_DAYS: '' });
    expect(config.briefTtlDays).toBe(30);
    ({ app } = createApp({ config, pool, enableLogging: false }));
  });
  afterAll(async () => {
    await pool?.query('DELETE FROM briefs');
    await pool?.end();
  });

  it('a saved brief expires 30 days after it is created', async () => {
    const saved = await request(app).post('/api/briefs').send(PAYLOAD);
    expect(saved.status).toBe(201);
    const row = (await pool.query(`SELECT EXTRACT(EPOCH FROM (expires_at - created_at)) AS secs FROM briefs WHERE token_hash = $1`, [hashBriefToken(saved.body.token)])).rows[0];
    expect(Math.abs(Number(row.secs) - 30 * 86400)).toBeLessThan(5);
  });

  it('after 29 days it still loads and cleanup keeps it; after 30 days it is gone, then deleted', async () => {
    const young = (await request(app).post('/api/briefs').send(PAYLOAD)).body.token;
    const old = (await request(app).post('/api/briefs').send(PAYLOAD)).body.token;

    await age(young, '29 days 23 hours');
    await age(old, '30 days 1 minute');

    expect((await request(app).get(`/api/briefs/${young}`)).status).toBe(200);
    expect((await request(app).get(`/api/briefs/${old}`)).status).toBe(404); // unreadable even before cleanup
    expect(await exists(old)).toBe(true);

    const purged = await cleanupExpiredBriefs(pool);
    expect(purged).toBeGreaterThanOrEqual(1);
    expect(await exists(old)).toBe(false); // the row is really deleted
    expect(await exists(young)).toBe(true);
    expect((await request(app).get(`/api/briefs/${young}`)).status).toBe(200);

    expect(await cleanupExpiredBriefs(pool)).toBe(0); // running it again deletes nothing more
  });

  it('cleanup runs safely when there is nothing to delete', async () => {
    await pool.query('DELETE FROM briefs WHERE expires_at <= NOW()');
    expect(await cleanupExpiredBriefs(pool)).toBe(0);
  });
});
