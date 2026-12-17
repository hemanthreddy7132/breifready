import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const { Pool } = pg;

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const MIGRATIONS_DIR = path.join(__dirname, 'migrations');

export function createPool(databaseUrl) {
  if (!databaseUrl) return null;
  return new Pool({
    connectionString: databaseUrl,
    max: 10,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 8000,
  });
}

export function generateBriefToken() {
  return crypto.randomBytes(32).toString('base64url');
}

/** SHA-256 of the token's UTF-8 bytes: the same value migration 003 computes in SQL. */
export function hashBriefToken(token) {
  return crypto.createHash('sha256').update(String(token), 'utf8').digest();
}

const sameHash = (stored, hash) =>
  Buffer.isBuffer(stored) && stored.length === hash.length && crypto.timingSafeEqual(stored, hash);

export async function runMigrations(pool) {
  if (!pool) return false;
  const files = (await fs.readdir(MIGRATIONS_DIR))
    .filter((f) => f.endsWith('.sql'))
    .sort();

  for (const file of files) {
    const sql = await fs.readFile(path.join(MIGRATIONS_DIR, file), 'utf8');
    await pool.query(sql);
  }
  return true;
}

export async function checkDatabaseHealth(pool) {
  if (!pool) {
    return { available: false, reason: 'DATABASE_URL not configured' };
  }
  try {
    await pool.query('SELECT 1');
    return { available: true };
  } catch (err) {
    return {
      available: false,
      reason: err?.code || 'Database unreachable',
    };
  }
}

export async function saveBriefRecord(pool, { brief, checklist, questions, originalRequest, ttlDays = 30 }) {
  const token = generateBriefToken();
  const expiresAt = new Date(Date.now() + ttlDays * 24 * 60 * 60 * 1000).toISOString();

  // Only the hash is stored (migration 003); the token itself is returned to the user once.
  const sql = `
    INSERT INTO briefs (token_hash, brief_json, checklist_json, questions_json, original_request, expires_at)
    VALUES ($1, $2::jsonb, $3::jsonb, $4::jsonb, $5, $6::timestamptz)
    RETURNING id, created_at, expires_at
  `;

  const result = await pool.query(sql, [
    hashBriefToken(token),
    JSON.stringify(brief),
    JSON.stringify(checklist),
    JSON.stringify(questions || []),
    originalRequest ?? null,
    expiresAt,
  ]);

  return { ...result.rows[0], token };
}

export async function getBriefRecordByToken(pool, token) {
  const hash = hashBriefToken(token);
  const sql = `
    SELECT id, token_hash, brief_json, checklist_json, questions_json, original_request, created_at, expires_at
    FROM briefs
    WHERE token_hash = $1 AND expires_at > NOW()
    LIMIT 1
  `;
  const result = await pool.query(sql, [hash]);
  const row = result.rows[0];
  // Re-check the hash in constant time (as for questionnaire tokens).
  return row && sameHash(row.token_hash, hash) ? row : null;
}

export async function deleteBriefRecordByToken(pool, token) {
  const sql = `
    DELETE FROM briefs
    WHERE token_hash = $1
    RETURNING id
  `;
  const result = await pool.query(sql, [hashBriefToken(token)]);
  return result.rows.length > 0;
}

export async function cleanupExpiredBriefs(pool) {
  if (!pool) return 0;
  const sql = `DELETE FROM briefs WHERE expires_at <= NOW()`;
  const result = await pool.query(sql);
  return result.rowCount || 0;
}
