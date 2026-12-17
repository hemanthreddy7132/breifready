/**
 * Real-database tests use TEST_DATABASE_URL only, and refuse to run when it equals DATABASE_URL
 * (from the environment or from .env), so they can never touch the production database.
 */
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';

export function assertSafeTestDatabaseUrl(testUrl, envUrl, dotenvUrl) {
  const norm = (u) => String(u || '').trim();
  if (!norm(testUrl)) return 'TEST_DATABASE_URL is not set.';
  if (norm(testUrl) === norm(envUrl) || norm(testUrl) === norm(dotenvUrl)) {
    return 'Refusing to run: TEST_DATABASE_URL is the same as DATABASE_URL. Use a separate test database.';
  }
  return null;
}

/** Returns TEST_DATABASE_URL ('' when unset); throws if it is the production URL. */
export function safeTestDatabaseUrl() {
  const testUrl = (process.env.TEST_DATABASE_URL || '').trim();
  if (!testUrl) return '';
  const envFile = path.resolve(import.meta.dirname, '../../.env');
  const dotenvUrl = fs.existsSync(envFile) ? dotenv.parse(fs.readFileSync(envFile)).DATABASE_URL : '';
  const refusal = assertSafeTestDatabaseUrl(testUrl, process.env.DATABASE_URL, dotenvUrl);
  if (refusal) throw new Error(refusal);
  return testUrl;
}
