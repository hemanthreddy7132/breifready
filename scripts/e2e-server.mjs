/**
 * Local server for the questionnaire end-to-end tests: the built app (dist/) plus the real API.
 *
 *   node scripts/e2e-server.mjs [port]         in-memory questionnaire store (default)
 *   TEST_DATABASE_URL=postgres://... node scripts/e2e-server.mjs
 *                                              real PostgreSQL (migrations run first)
 *
 * Never uses DATABASE_URL, and refuses to start if TEST_DATABASE_URL equals DATABASE_URL (from the
 * environment or .env) or if NODE_ENV is production. AI is always off here.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const port = Number(process.argv[2] || process.env.E2E_API_PORT || 4174);

if (process.env.NODE_ENV === 'production') {
  console.error('[e2e-server] Refusing to run with NODE_ENV=production.');
  process.exit(1);
}

const envFile = path.join(root, '.env');
const dotenvUrl = fs.existsSync(envFile) ? (dotenv.parse(fs.readFileSync(envFile)).DATABASE_URL || '').trim() : '';
const testUrl = (process.env.TEST_DATABASE_URL || '').trim();
if (testUrl && (testUrl === (process.env.DATABASE_URL || '').trim() || testUrl === dotenvUrl)) {
  console.error('[e2e-server] Refusing: TEST_DATABASE_URL is the same as DATABASE_URL.');
  process.exit(1);
}

// Keys from .env must not reach this server: blank them before the app loads its config.
for (const key of ['DATABASE_URL', 'GEMINI_API_KEY', 'OPENAI_API_KEY']) process.env[key] = '';

const { createApp } = await import('../server/app.js');
const { loadConfig } = await import('../server/config.js');
const { createMemoryQuestionnaireStore, createPgQuestionnaireStore } = await import('../server/questionnaireStore.js');
const { createPool, runMigrations } = await import('../server/db.js');

let store;
let pool = null;
if (testUrl) {
  pool = createPool(testUrl);
  await runMigrations(pool);
  store = createPgQuestionnaireStore(pool);
} else {
  store = createMemoryQuestionnaireStore();
}

const config = loadConfig({
  NODE_ENV: 'test',
  PORT: String(port),
  HOST: '127.0.0.1',
  DATABASE_URL: '',
  GEMINI_API_KEY: '',
  OPENAI_API_KEY: '',
  ALLOWED_ORIGINS: `http://127.0.0.1:${port}`,
  RATE_LIMIT_GENERAL_MAX: '5000',
  QN_CREATE_PER_IP: '500',
  QN_SUBMIT_PER_IP: '500',
});
const { app } = createApp({ config, pool: null, questionnaireStore: store, enableLogging: false, staticDir: path.join(root, 'dist') });
const server = app.listen(port, '127.0.0.1', () => {
  console.log(`[e2e-server] http://127.0.0.1:${port} (${store.kind} questionnaire store)`);
});
const stop = () => server.close(async () => {
  await pool?.end().catch(() => {});
  process.exit(0);
});
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
