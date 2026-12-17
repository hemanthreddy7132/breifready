/**
 * Migration 003 (hashed saved-brief tokens) against a REAL PostgreSQL database.
 *
 *   TEST_DATABASE_URL=postgres://... npm run test:pg
 *
 * Skipped without TEST_DATABASE_URL; refuses a TEST_DATABASE_URL equal to DATABASE_URL.
 * LIVE_SQL is the exact SQL of the code deployed before migration 003 (commit 506937a), so these
 * tests show that links saved before the migration, and links saved by the old code while the new
 * code is being deployed, keep working.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createPool, generateBriefToken, hashBriefToken, runMigrations } from '../server/db.js';
import { createApp } from '../server/app.js';
import { loadConfig } from '../server/config.js';
import { safeTestDatabaseUrl } from './helpers/testDb.js';

const TEST_URL = safeTestDatabaseUrl();
const pool = TEST_URL ? createPool(TEST_URL) : null;

const LIVE_SQL = {
  insert: `
    INSERT INTO briefs (token, brief_json, checklist_json, questions_json, original_request, expires_at)
    VALUES ($1, $2::jsonb, $3::jsonb, $4::jsonb, $5, $6::timestamptz)
    RETURNING id, token, created_at, expires_at`,
  select: `
    SELECT id, token, brief_json, checklist_json, questions_json, original_request, created_at, expires_at
    FROM briefs
    WHERE token = $1 AND expires_at > NOW()
    LIMIT 1`,
  delete: `DELETE FROM briefs WHERE token = $1 RETURNING id`,
};
const liveSave = async (label) => {
  const token = generateBriefToken();
  const expires = new Date(Date.now() + 30 * 86400000).toISOString();
  await pool.query(LIVE_SQL.insert, [token, JSON.stringify([{ key: 'deliverable', label: 'Deliverable', value: label, confirmed: true }]), '[]', '[]', null, expires]);
  return token;
};
const PAYLOAD = {
  brief: [{ key: 'deliverable', label: 'Deliverable', value: 'website', confirmed: true }],
  checklist: [],
  questions: [],
  includeOriginalRequest: false,
};
const migration = (name) => fs.readFile(path.resolve(import.meta.dirname, '../server/migrations', name), 'utf8');

describe.skipIf(!TEST_URL)('PostgreSQL: migration 003, hashed saved-brief tokens', () => {
  let app;
  let beforeToken;

  beforeAll(async () => {
    // Start from the schema the live database had before 003: briefs from migration 001 only.
    await pool.query('DROP TABLE IF EXISTS briefs CASCADE');
    await pool.query('DROP FUNCTION IF EXISTS briefs_fill_token_hash() CASCADE');
    await pool.query(await migration('001_create_briefs.sql'));
    beforeToken = await liveSave('saved before migration 003');
    await runMigrations(pool); // 001, 002, 003
    await runMigrations(pool); // idempotent
    const config = loadConfig({ NODE_ENV: 'test', DATABASE_URL: '', GEMINI_API_KEY: '', GROQ_API_KEY: '', ALLOWED_ORIGINS: '', BRIEF_TTL_DAYS: '' });
    ({ app } = createApp({ config, pool, enableLogging: false }));
  });
  afterAll(async () => {
    await pool?.query('DELETE FROM briefs');
    await pool?.end();
  });

  it('backfills the hash of existing rows with the same SHA-256 the server computes', async () => {
    const { rows } = await pool.query('SELECT token, token_hash FROM briefs WHERE token = $1', [beforeToken]);
    expect(rows[0].token_hash).toEqual(hashBriefToken(beforeToken));
    expect(rows[0].token_hash).toEqual(crypto.createHash('sha256').update(beforeToken).digest());
  });

  it('a link saved before the migration still loads and deletes through the new code', async () => {
    const res = await request(app).get(`/api/briefs/${beforeToken}`);
    expect(res.status).toBe(200);
    expect(res.body.token).toBe(beforeToken);
    expect(res.body.brief[0].value).toBe('saved before migration 003');
    expect((await request(app).delete(`/api/briefs/${beforeToken}`)).status).toBe(200);
    expect((await request(app).get(`/api/briefs/${beforeToken}`)).status).toBe(404);
  });

  it('the live (old) code keeps working after the migration: its saves get a hash and the new code reads them', async () => {
    const token = await liveSave('saved by the old code after 003');
    const old = await pool.query(LIVE_SQL.select, [token]);
    expect(old.rows[0].token).toBe(token); // old code can still read its own link
    const viaNew = await request(app).get(`/api/briefs/${token}`);
    expect(viaNew.status).toBe(200);
    expect(viaNew.body.brief[0].value).toBe('saved by the old code after 003');
    expect((await pool.query(LIVE_SQL.delete, [token])).rowCount).toBe(1); // old delete works too
  });

  it('the new code stores only the hash: no plain token anywhere in the row', async () => {
    const saved = await request(app).post('/api/briefs').send(PAYLOAD);
    expect(saved.status).toBe(201);
    const token = saved.body.token;
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const { rows } = await pool.query('SELECT * FROM briefs WHERE token_hash = $1', [hashBriefToken(token)]);
    expect(rows).toHaveLength(1);
    expect(rows[0].token).toBeNull();
    expect(JSON.stringify(rows[0])).not.toContain(token);
    expect((await request(app).get(`/api/briefs/${token}`)).status).toBe(200);
    expect((await request(app).delete(`/api/briefs/${token}`)).status).toBe(200);
    expect((await pool.query('SELECT 1 FROM briefs WHERE token_hash = $1', [hashBriefToken(token)])).rowCount).toBe(0);
  });

  it('a wrong token, or the hash itself used as a token, gets 404', async () => {
    const token = (await request(app).post('/api/briefs').send(PAYLOAD)).body.token;
    expect((await request(app).get(`/api/briefs/${generateBriefToken()}`)).status).toBe(404);
    expect((await request(app).get(`/api/briefs/${hashBriefToken(token).toString('base64url')}`)).status).toBe(404);
    expect((await request(app).delete(`/api/briefs/${generateBriefToken()}`)).status).toBe(404);
  });

  it('schema: token is nullable, token_hash is unique and required (32 bytes)', async () => {
    const cols = await pool.query(`SELECT column_name, is_nullable FROM information_schema.columns WHERE table_name = 'briefs' AND column_name IN ('token','token_hash') ORDER BY 1`);
    expect(cols.rows).toEqual([{ column_name: 'token', is_nullable: 'YES' }, { column_name: 'token_hash', is_nullable: 'YES' }]);
    const idx = await pool.query(`SELECT indexdef FROM pg_indexes WHERE indexname = 'idx_briefs_token_hash'`);
    expect(idx.rows[0].indexdef).toMatch(/UNIQUE INDEX .*\(token_hash\)/);
    // Neither a token nor a hash: rejected by the CHECK constraint.
    await expect(pool.query(`INSERT INTO briefs (brief_json, checklist_json) VALUES ('[]', '[]')`)).rejects.toThrow(/briefs_token_hash_valid/);
    // A hash of the wrong length: rejected.
    await expect(pool.query(`INSERT INTO briefs (token_hash, brief_json, checklist_json) VALUES ('\\x00', '[]', '[]')`)).rejects.toThrow(/briefs_token_hash_valid/);
  });
});
