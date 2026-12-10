import { loadConfig, validateProductionEnv } from './config.js';
import { cleanupExpiredBriefs, createPool, runMigrations } from './db.js';
import { createApp } from './app.js';

async function start() {
  const config = loadConfig();

  const envCheck = validateProductionEnv(config);
  if (!envCheck.ok) {
    console.error(`[Startup Error] ${envCheck.error}`);
    process.exit(1);
  }

  const pool = createPool(config.databaseUrl);

  if (pool) {
    try {
      await runMigrations(pool);
      const purged = await cleanupExpiredBriefs(pool);
      console.log(`[DB] Connected & migrations ready (expired briefs cleaned: ${purged}).`);
    } catch (err) {
      console.warn(
        `[DB] Warning: PostgreSQL unavailable at startup (${err?.code || err?.message}). Save brief will stay unavailable while core/AI endpoints run.`
      );
    }
  } else {
    console.log('[DB] DATABASE_URL not set; running without optional Save brief database.');
  }

  if (!config.geminiApiKey && !config.openaiApiKey) {
    console.log('[AI] No GEMINI_API_KEY or OPENAI_API_KEY set; starting with rule-based extraction only.');
  }

  const { app } = createApp({ config, pool });

  const server = app.listen(config.port, config.host, () => {
    console.log(`[BriefReady API] Listening on http://${config.host}:${config.port}`);
  });

  // Periodic cleanup job for expired briefs (30-day TTL)
  const cleanupTimer = pool
    ? setInterval(async () => {
        try {
          await cleanupExpiredBriefs(pool);
        } catch {
          // Ignore transient DB outages; next tick will retry
        }
      }, config.cleanupIntervalMs)
    : null;
  if (cleanupTimer?.unref) cleanupTimer.unref();

  const shutdown = async (signal) => {
    console.log(`[BriefReady API] Received ${signal}, shutting down gracefully...`);
    if (cleanupTimer) clearInterval(cleanupTimer);
    server.close(async () => {
      if (pool) {
        try {
          await pool.end();
        } catch {
          // ignore
        }
      }
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 5000).unref();
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

start().catch((err) => {
  console.error('[BriefReady API] Fatal startup error:', err);
  process.exit(1);
});
