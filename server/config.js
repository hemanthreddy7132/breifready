import 'dotenv/config';
import { QUESTIONNAIRE_LIMITS } from '../src/engine/questionnaireLimits.js';

export const KNOWN_AI_PROVIDERS = ['gemini', 'groq'];

/** "gemini, Groq ,foo" -> ['gemini', 'groq']: known names only, lower case, no repeats. Default: gemini. */
export function parseProviderList(value) {
  const raw = value === undefined || value === null || !String(value).trim() ? 'gemini' : String(value);
  const out = [];
  for (const name of raw.split(',').map((p) => p.trim().toLowerCase())) {
    if (KNOWN_AI_PROVIDERS.includes(name) && !out.includes(name)) out.push(name);
  }
  return out;
}

export function loadConfig(overrides = {}) {
  const env = { ...process.env, ...overrides };
  const nodeEnv = env.NODE_ENV || 'development';

  const hasExplicitAllowedOrigins = Boolean(
    env.ALLOWED_ORIGINS && String(env.ALLOWED_ORIGINS).trim()
  );

  let allowedOrigins = [];
  if (hasExplicitAllowedOrigins) {
    allowedOrigins = String(env.ALLOWED_ORIGINS)
      .split(',')
      .map((o) => o.trim().replace(/\/$/, ''))
      .filter(Boolean);
  } else if (env.RENDER_EXTERNAL_URL) {
    allowedOrigins = [String(env.RENDER_EXTERNAL_URL).trim().replace(/\/$/, '')];
  } else if (nodeEnv !== 'production') {
    allowedOrigins = [
      'http://localhost:5173',
      'http://127.0.0.1:5173',
      'http://localhost:4173',
      'http://127.0.0.1:4173',
    ];
  }

  if (env.RENDER_EXTERNAL_URL) {
    const renderOrigin = String(env.RENDER_EXTERNAL_URL).trim().replace(/\/$/, '');
    if (renderOrigin && !allowedOrigins.includes(renderOrigin)) {
      allowedOrigins.push(renderOrigin);
    }
  }

  return {
    port: Number(env.PORT || 8787),
    host: env.HOST || '0.0.0.0',
    nodeEnv,
    version: env.APP_VERSION || '1.0.0',
    allowedOrigins,
    databaseUrl: env.DATABASE_URL ? String(env.DATABASE_URL).trim() : '',
    geminiApiKey: env.GEMINI_API_KEY ? String(env.GEMINI_API_KEY).trim() : '',
    geminiModel: env.GEMINI_MODEL || 'gemini-flash-lite-latest',
    geminiFallbackModel:
      env.GEMINI_FALLBACK_MODEL !== undefined
        ? String(env.GEMINI_FALLBACK_MODEL).trim()
        : 'gemini-flash-latest',
    // Ordered AI providers: each is tried in turn; one without a key is skipped (Round 3, Stage 7).
    aiProviders: parseProviderList(env.AI_PROVIDERS),
    groqApiKey: env.GROQ_API_KEY ? String(env.GROQ_API_KEY).trim() : '',
    groqModel: env.GROQ_MODEL ? String(env.GROQ_MODEL).trim() : 'openai/gpt-oss-120b',
    aiTimeoutMs: Math.max(200, Number(env.AI_TIMEOUT_MS || 8000)),
    // A provider that is not the last one in the chain gets at most this long, so the next one
    // still has time; the whole chain stops at AI_TOTAL_TIMEOUT_MS.
    aiProviderTimeoutMs: Math.max(200, Number(env.AI_PROVIDER_TIMEOUT_MS || 9000)),
    aiTotalTimeoutMs: Math.max(200, Number(env.AI_TOTAL_TIMEOUT_MS || 19000)),
    aiHealthTtlMs: Math.max(1000, Number(env.AI_HEALTH_TTL_MS || 600000)),
    aiDailyCap: Math.max(1, Number(env.AI_DAILY_CAP || 200)),
    jsonBodyLimit: env.JSON_BODY_LIMIT || '100kb',
    maxRequestChars: Math.max(100, Number(env.MAX_REQUEST_CHARS || 25000)),
    rateLimitWindowMs: Math.max(1000, Number(env.RATE_LIMIT_WINDOW_MS || 60000)),
    rateLimitGeneralMax: Math.max(1, Number(env.RATE_LIMIT_GENERAL_MAX || 120)),
    rateLimitExtractMax: Math.max(1, Number(env.RATE_LIMIT_EXTRACT_MAX || 10)),
    briefWriteWindowMs: Math.max(1000, Number(env.BRIEF_WRITE_WINDOW_MS || 3600000)),
    briefWritePerIp: Math.max(1, Number(env.BRIEF_WRITE_PER_IP || 20)),
    briefWriteGlobal: Math.max(1, Number(env.BRIEF_WRITE_GLOBAL || 300)),
    briefTtlDays: Math.max(1, Number(env.BRIEF_TTL_DAYS || 30)),
    cleanupIntervalMs: Math.max(1000, Number(env.CLEANUP_INTERVAL_MS || 3600000)),
    // Client questionnaires (Stage 3)
    qnCreateWindowMs: Math.max(1000, Number(env.QN_CREATE_WINDOW_MS || 3600000)),
    qnCreatePerIp: Math.max(1, Number(env.QN_CREATE_PER_IP || 20)),
    qnCreateGlobal: Math.max(1, Number(env.QN_CREATE_GLOBAL || 300)),
    qnSubmitWindowMs: Math.max(1000, Number(env.QN_SUBMIT_WINDOW_MS || 900000)),
    qnSubmitPerIp: Math.max(1, Number(env.QN_SUBMIT_PER_IP || 10)),
    qnSubmitGlobal: Math.max(1, Number(env.QN_SUBMIT_GLOBAL || 300)),
    qnAnswersBodyLimit: env.QN_ANSWERS_BODY_LIMIT || '512kb',
    qnRetentionDays: Math.max(0, Number(env.QN_RETENTION_DAYS ?? QUESTIONNAIRE_LIMITS.retentionDays)),
    // Cloud projects & device pairing (Round 3)
    cloudProjectBodyLimit: env.CLOUD_PROJECT_BODY_LIMIT || '512kb',
    cloudWritePerIp: Math.max(1, Number(env.CLOUD_WRITE_PER_IP || 60)),
    cloudWriteGlobal: Math.max(1, Number(env.CLOUD_WRITE_GLOBAL || 600)),
    clientActionPerIp: Math.max(1, Number(env.CLIENT_ACTION_PER_IP || 20)),
    pairAttemptPerIp: Math.max(1, Number(env.PAIR_ATTEMPT_PER_IP || 8)),
    pairAttemptGlobal: Math.max(1, Number(env.PAIR_ATTEMPT_GLOBAL || 60)),
  };
}

/**
 * Validates required environment variables before booting in production.
 * Note: GEMINI_API_KEY is optional — the app must still start without them.
 */
export function validateProductionEnv(config) {
  if (config.nodeEnv !== 'production') {
    return { ok: true, missing: [], error: null };
  }

  const missing = [];
  if (!config.databaseUrl) {
    missing.push('DATABASE_URL');
  }
  if (!config.allowedOrigins || config.allowedOrigins.length === 0) {
    missing.push('ALLOWED_ORIGINS (or RENDER_EXTERNAL_URL)');
  }

  if (missing.length > 0) {
    return {
      ok: false,
      missing,
      error: `Missing required production environment variable(s): ${missing.join(', ')}. Configure them before starting BriefReady in production.`,
    };
  }

  return { ok: true, missing: [], error: null };
}
