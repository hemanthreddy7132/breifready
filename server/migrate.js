import { loadConfig } from './config.js';
import { createPool, runMigrations } from './db.js';

async function main() {
  const config = loadConfig();
  if (!config.databaseUrl) {
    console.error('[migrate] DATABASE_URL is not set. Aborting.');
    process.exit(1);
  }

  const pool = createPool(config.databaseUrl);
  try {
    await runMigrations(pool);
    console.log('[migrate] Database migrations applied successfully.');
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error('[migrate] Migration failed:', err.message);
  process.exit(1);
});
