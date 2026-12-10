import 'dotenv/config';

export function loadConfig(overrides = {}) {
  const env = { ...process.env, ...overrides };

  const allowedOriginsRaw =
    env.ALLOWED_ORIGINS ||
    'http://localhost:5173,http://127.0.0.1:5173,http://localhost:4173,http://127.0.0.1:4173';

  const allowedOrigins = allowedOriginsRaw
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  return {
    port: Number(env.PORT || 8787),
    nodeEnv: env.NODE_ENV || 'development',
    version: env.APP_VERSION || '1.0.0',
    allowedOrigins,
    databaseUrl: env.DATABASE_URL ? String(env.DATABASE_URL).trim() : '',
    geminiApiKey: env.GEMINI_API_KEY ? String(env.GEMINI_API_KEY).trim() : '',
    geminiModel: env.GEMINI_MODEL || 'gemini-flash-lite-latest',
    openaiApiKey: env.OPENAI_API_KEY ? String(env.OPENAI_API_KEY).trim() : '',
    openaiModel: env.OPENAI_MODEL || 'gpt-4o-mini',
    aiTimeoutMs: Math.max(200, Number(env.AI_TIMEOUT_MS || 8000)),
    aiHealthTtlMs: Math.max(1000, Number(env.AI_HEALTH_TTL_MS || 300000)),
    jsonBodyLimit: env.JSON_BODY_LIMIT || '100kb',
    maxRequestChars: Math.max(100, Number(env.MAX_REQUEST_CHARS || 25000)),
    rateLimitWindowMs: Math.max(1000, Number(env.RATE_LIMIT_WINDOW_MS || 60000)),
    rateLimitGeneralMax: Math.max(1, Number(env.RATE_LIMIT_GENERAL_MAX || 120)),
    rateLimitExtractMax: Math.max(1, Number(env.RATE_LIMIT_EXTRACT_MAX || 15)),
    briefTtlDays: Math.max(1, Number(env.BRIEF_TTL_DAYS || 30)),
    cleanupIntervalMs: Math.max(1000, Number(env.CLEANUP_INTERVAL_MS || 3600000)),
  };
}
