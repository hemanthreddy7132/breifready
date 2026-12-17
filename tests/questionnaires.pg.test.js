/**
 * Runs the questionnaire API suite against a REAL PostgreSQL database.
 *
 *   TEST_DATABASE_URL=postgres://... npm run test:pg
 *
 * Skipped when TEST_DATABASE_URL is not set. Refuses to run if TEST_DATABASE_URL is the same as
 * DATABASE_URL (from the environment or from .env), so it can never touch the production database.
 */
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createPool, runMigrations } from '../server/db.js';
import { createApp } from '../server/app.js';
import { createPgQuestionnaireStore } from '../server/questionnaireStore.js';
import { hashQuestionnaireToken } from '../server/questionnaires.js';
import { defineQuestionnaireApiSuite, makeQnConfig, SAMPLE_QUESTIONS } from './helpers/questionnaireApiSuite.js';

const TEST_URL = (process.env.TEST_DATABASE_URL || '').trim();

export function assertSafeTestDatabaseUrl(testUrl, envUrl, dotenvUrl) {
  const norm = (u) => String(u || '').trim();
  if (!norm(testUrl)) return 'TEST_DATABASE_URL is not set.';
  if (norm(testUrl) === norm(envUrl) || norm(testUrl) === norm(dotenvUrl)) {
    return 'Refusing to run: TEST_DATABASE_URL is the same as DATABASE_URL. Use a separate test database.';
  }
  return null;
}

const envFile = path.resolve(__dirname, '../.env');
const dotenvUrl = fs.existsSync(envFile) ? dotenv.parse(fs.readFileSync(envFile)).DATABASE_URL : '';
const refusal = TEST_URL ? assertSafeTestDatabaseUrl(TEST_URL, process.env.DATABASE_URL, dotenvUrl) : null;
if (refusal) throw new Error(refusal);

describe('TEST_DATABASE_URL safety guard', () => {
  it('refuses a test URL equal to DATABASE_URL (env or .env) and accepts a different one', () => {
    expect(assertSafeTestDatabaseUrl('postgres://a/prod', 'postgres://a/prod', '')).toMatch(/Refusing/);
    expect(assertSafeTestDatabaseUrl(' postgres://a/prod ', '', 'postgres://a/prod')).toMatch(/Refusing/);
    expect(assertSafeTestDatabaseUrl('postgres://a/test', 'postgres://a/prod', 'postgres://a/prod')).toBeNull();
  });
});

const pool = TEST_URL ? createPool(TEST_URL) : null;
afterAll(async () => {
  await pool?.end();
});

describe.skipIf(!TEST_URL)('PostgreSQL: migration 002', () => {
  beforeAll(async () => {
    await runMigrations(pool);
    await runMigrations(pool); // idempotent: running twice must not fail
    await pool.query('DELETE FROM questionnaires');
  });
  it('creates both tables, hash/expiry indexes and a cascading foreign key; briefs (001) is untouched', async () => {
    const tables = await pool.query(
      `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_name IN ('briefs','questionnaires','questionnaire_answers') ORDER BY 1`
    );
    expect(tables.rows.map((r) => r.table_name)).toEqual(['briefs', 'questionnaire_answers', 'questionnaires']);
    const idx = await pool.query(`SELECT indexname FROM pg_indexes WHERE tablename IN ('questionnaires','questionnaire_answers')`);
    const names = idx.rows.map((r) => r.indexname);
    for (const n of ['idx_questionnaires_client_token_hash', 'idx_questionnaires_owner_token_hash', 'idx_questionnaires_expires_at', 'idx_questionnaire_answers_questionnaire_id']) {
      expect(names).toContain(n);
    }
    const fk = await pool.query(
      `SELECT confdeltype FROM pg_constraint WHERE conrelid = 'questionnaire_answers'::regclass AND contype = 'f'`
    );
    expect(fk.rows[0].confdeltype).toBe('c'); // ON DELETE CASCADE
  });

  it('stores only token hashes; deleting a questionnaire cascades to its answers', async () => {
    const app = createApp({ config: makeQnConfig(), pool: null, questionnaireStore: createPgQuestionnaireStore(pool), enableLogging: false, serveStatic: false }).app;
    const { clientToken, ownerToken } = (await request(app).post('/api/questionnaires').send({ title: 'PG check', questions: SAMPLE_QUESTIONS })).body;
    await request(app).post(`/api/q/${clientToken}/answers`).send({ answers: [{ id: 'q1', answer: 'Budget is $8,000.' }] });

    const dump = await pool.query(`SELECT q.*, a.answers_json FROM questionnaires q LEFT JOIN questionnaire_answers a ON a.questionnaire_id = q.id WHERE q.owner_token_hash = $1`, [hashQuestionnaireToken(ownerToken)]);
    expect(dump.rows).toHaveLength(1);
    const text = JSON.stringify(dump.rows[0]);
    expect(text).not.toContain(clientToken);
    expect(text).not.toContain(ownerToken);
    expect(dump.rows[0].client_token_hash).toHaveLength(32);

    const id = dump.rows[0].id;
    expect((await request(app).delete(`/api/owner/${ownerToken}`)).status).toBe(200);
    const left = await pool.query('SELECT COUNT(*)::int AS n FROM questionnaire_answers WHERE questionnaire_id = $1', [id]);
    expect(left.rows[0].n).toBe(0);
  });

  it('health reports questionnaires available', async () => {
    expect(await createPgQuestionnaireStore(pool).health()).toEqual({ available: true });
  });
});

if (TEST_URL) {
  defineQuestionnaireApiSuite('PostgreSQL store', async () => ({ store: createPgQuestionnaireStore(pool) }));
}

describe.skipIf(!TEST_URL)('PostgreSQL: database down', () => {
  it('an unreachable database gives 503 and health says unavailable', async () => {
    const deadPool = createPool('postgres://nobody:nothing@127.0.0.1:1/none');
    const store = createPgQuestionnaireStore(deadPool);
    const app = createApp({ config: makeQnConfig(), pool: null, questionnaireStore: store, enableLogging: false, serveStatic: false }).app;
    expect((await store.health()).available).toBe(false);
    const res = await request(app).post('/api/questionnaires').send({ title: 'T', questions: SAMPLE_QUESTIONS });
    expect(res.status).toBe(503);
    expect(res.body.code).toBe('DB_UNAVAILABLE');
    await deadPool.end();
  });
});
