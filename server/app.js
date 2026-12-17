import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import rateLimit from 'express-rate-limit';
import { loadConfig } from './config.js';
import {
  checkDatabaseHealth,
  deleteBriefRecordByToken,
  getBriefRecordByToken,
  saveBriefRecord,
} from './db.js';
import {
  checkAiHealth,
  createAiHealthTracker,
  runVerifiedAiExtraction,
} from './aiService.js';
import {
  validateExtractBody,
  validateSaveBriefBody,
  validateTokenParam,
} from './validation.js';
import { createPgQuestionnaireStore } from './questionnaireStore.js';
import { mountQuestionnaireRoutes } from './questionnaires.js';
import { createPgCloudProjectStore } from './cloudProjectStore.js';
import { mountCloudProjectRoutes } from './cloudProjects.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_DIST_DIR = path.resolve(__dirname, '../dist');

// Never log tokens: any path segment after briefs/, q/, owner/, or workspace/ is replaced.
export function maskLogPath(pathStr) {
  return String(pathStr).replace(/\/(briefs|q|owner|workspace)\/[^/]+/g, '/$1/:token');
}

const PRIVATE_PAGE = /^\/(?:q|owner|workspace|pair)(?:\/|$)/;
const ANSWERS_PATH = /^\/api\/q\/[^/]+\/answers\/?$/;
const CLOUD_PROJECT_PATH = /^\/api\/(?:projects|workspace|pair)(?:\/|$)/;

function isOriginAllowed(origin, config, req) {
  const normalized = String(origin || '').replace(/\/$/, '');
  const host = req?.get?.('host');
  const selfOrigin = host ? `${req.protocol}://${host}` : '';
  if (selfOrigin && normalized === selfOrigin) {
    return true;
  }
  if (config.allowedOrigins.includes(normalized)) {
    return true;
  }
  if (config.nodeEnv !== 'production') {
    return /^https?:\/\/(?:localhost|127\.0\.0\.1)(?::\d{1,5})?$/i.test(normalized);
  }
  return false;
}

export function createApp({
  config: configOverrides,
  pool = null,
  fetchImpl = fetch,
  enableLogging = true,
  serveStatic = true,
  staticDir = DEFAULT_DIST_DIR,
  questionnaireStore,
  cloudProjectStore,
  now,
} = {}) {
  const config =
    configOverrides && typeof configOverrides.port === 'number'
      ? configOverrides
      : loadConfig(configOverrides);

  const qnStore = questionnaireStore !== undefined ? questionnaireStore : pool ? createPgQuestionnaireStore(pool) : null;
  const cpStore = cloudProjectStore !== undefined ? cloudProjectStore : pool ? createPgCloudProjectStore(pool) : null;
  const app = express();
  const aiTracker = createAiHealthTracker();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  // Security headers
  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    })
  );

  // Privacy-preserving request logging (never logs bodies, request text, brief content, or tokens)
  if (enableLogging) {
    app.use((req, res, next) => {
      const start = Date.now();
      const requestId = crypto.randomUUID().slice(0, 8);
      res.on('finish', () => {
        const ms = Date.now() - start;
        console.log(
          `[API] ${requestId} ${req.method} ${maskLogPath(req.path)} -> ${res.statusCode} (${ms}ms)`
        );
      });
      next();
    });
  }

  // Restricted CORS (allows any localhost/127.0.0.1 port in dev/preview; strict ALLOWED_ORIGINS in production)
  const corsOptionsDelegate = (req, callback) => {
    const origin = req.header('Origin');
    if (!origin) {
      return callback(null, { origin: false });
    }
    if (isOriginAllowed(origin, config, req)) {
      return callback(null, {
        origin: true,
        methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
        allowedHeaders: ['Content-Type'],
        maxAge: 600,
      });
    }
    const err = new Error('Origin not allowed by CORS policy.');
    err.status = 403;
    err.code = 'CORS_FORBIDDEN';
    return callback(err);
  };
  app.use('/api', cors(corsOptionsDelegate));

  // JSON body parser with size limit (questionnaire answers & cloud projects use their own, larger limit)
  const jsonParser = express.json({ limit: config.jsonBodyLimit });
  app.use((req, res, next) =>
    ANSWERS_PATH.test(req.path) || CLOUD_PROJECT_PATH.test(req.path) ? next() : jsonParser(req, res, next)
  );

  // Rate limiting
  const generalLimiter = rateLimit({
    windowMs: config.rateLimitWindowMs,
    limit: config.rateLimitGeneralMax,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    handler: (_req, res) => {
      res.status(429).json({
        error: 'Too many requests. Please slow down and try again shortly.',
        code: 'RATE_LIMITED',
      });
    },
  });

  const extractLimiter = rateLimit({
    windowMs: config.rateLimitWindowMs,
    limit: config.rateLimitExtractMax,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    handler: (_req, res) => {
      res.status(429).json({
        error: 'AI limit reached, rule-based review still works.',
        code: 'RATE_LIMITED',
        kind: 'rate-limited',
      });
    },
  });

  const briefWriteLimiters = [
    rateLimit({
      windowMs: config.briefWriteWindowMs,
      limit: config.briefWritePerIp,
      standardHeaders: 'draft-7',
      legacyHeaders: false,
      handler: (_req, res) => {
        res.status(429).json({
          error: 'Too many briefs saved from this network. Please try again later.',
          code: 'RATE_LIMITED',
        });
      },
    }),
    rateLimit({
      windowMs: config.briefWriteWindowMs,
      limit: config.briefWriteGlobal,
      standardHeaders: 'draft-7',
      legacyHeaders: false,
      keyGenerator: () => 'global',
      handler: (_req, res) => {
        res.status(429).json({
          error: 'Brief saving is busy right now. Please try again later.',
          code: 'RATE_LIMITED',
        });
      },
    }),
  ];

  app.use('/api', generalLimiter);

  // GET /api/health
  app.get('/api/health', async (_req, res) => {
    const database = await checkDatabaseHealth(pool);
    const ai = await checkAiHealth(config, fetchImpl, aiTracker, { enableLogging });
    const questionnaires = qnStore ? await qnStore.health() : { available: false, reason: 'DATABASE_URL not configured' };
    const cloudProjects = cpStore ? await cpStore.health() : { available: false, reason: 'DATABASE_URL not configured' };
    res.json({
      status: 'ok',
      version: config.version,
      database,
      ai,
      questionnaires,
      cloudProjects,
    });
  });

  // POST /api/extract
  app.post('/api/extract', extractLimiter, async (req, res) => {
    const validation = validateExtractBody(req.body, config.maxRequestChars);
    if (!validation.ok) {
      return res.status(validation.status).json({
        error: validation.error,
        code: validation.code,
      });
    }

    const result = await runVerifiedAiExtraction(validation.text, config, fetchImpl, aiTracker, {
      enableLogging,
    });
    if (!result.ok) {
      return res.status(result.status).json({
        error: result.error,
        code: result.code,
        ...(result.kind ? { kind: result.kind } : {}),
      });
    }

    return res.json({
      proposals: result.proposals,
      rejectedCount: result.rejectedCount,
      provider: result.provider,
      model: result.model,
    });
  });

  // POST /api/briefs (Save brief)
  app.post('/api/briefs', ...briefWriteLimiters, async (req, res) => {
    if (!pool) {
      return res.status(503).json({
        error: 'Saving is currently unavailable (database is not configured). Your local brief remains active.',
        code: 'DB_UNAVAILABLE',
      });
    }

    const validation = validateSaveBriefBody(req.body, config.maxRequestChars);
    if (!validation.ok) {
      return res.status(validation.status).json({
        error: validation.error,
        code: validation.code,
      });
    }

    try {
      const saved = await saveBriefRecord(pool, {
        ...validation.data,
        ttlDays: config.briefTtlDays,
      });
      return res.status(201).json({
        id: saved.id,
        token: saved.token,
        createdAt: saved.created_at,
        expiresAt: saved.expires_at,
      });
    } catch {
      return res.status(503).json({
        error: 'Saving is currently unavailable because the database could not be reached.',
        code: 'DB_UNAVAILABLE',
      });
    }
  });

  // GET /api/briefs/:token (Load brief)
  app.get('/api/briefs/:token', async (req, res) => {
    const tokenCheck = validateTokenParam(req.params.token);
    if (!tokenCheck.ok) {
      return res.status(tokenCheck.status).json({
        error: tokenCheck.error,
        code: tokenCheck.code,
      });
    }

    if (!pool) {
      return res.status(503).json({
        error: 'Loading saved briefs is currently unavailable (database is not configured).',
        code: 'DB_UNAVAILABLE',
      });
    }

    try {
      const row = await getBriefRecordByToken(pool, tokenCheck.token);
      if (!row) {
        return res.status(404).json({
          error: 'Saved brief was not found or has expired.',
          code: 'NOT_FOUND',
        });
      }

      return res.json({
        token: tokenCheck.token,
        brief: row.brief_json,
        checklist: row.checklist_json,
        questions: row.questions_json || [],
        originalRequest: row.original_request,
        createdAt: row.created_at,
        expiresAt: row.expires_at,
      });
    } catch {
      return res.status(503).json({
        error: 'Loading saved briefs is currently unavailable because the database is offline.',
        code: 'DB_UNAVAILABLE',
      });
    }
  });

  // DELETE /api/briefs/:token (Delete brief)
  app.delete('/api/briefs/:token', async (req, res) => {
    const tokenCheck = validateTokenParam(req.params.token);
    if (!tokenCheck.ok) {
      return res.status(tokenCheck.status).json({
        error: tokenCheck.error,
        code: tokenCheck.code,
      });
    }

    if (!pool) {
      return res.status(503).json({
        error: 'Deleting saved briefs is currently unavailable (database is not configured).',
        code: 'DB_UNAVAILABLE',
      });
    }

    try {
      const deleted = await deleteBriefRecordByToken(pool, tokenCheck.token);
      if (!deleted) {
        return res.status(404).json({
          error: 'Saved brief was not found.',
          code: 'NOT_FOUND',
        });
      }
      return res.json({ deleted: true });
    } catch {
      return res.status(503).json({
        error: 'Deleting saved briefs is currently unavailable because the database is offline.',
        code: 'DB_UNAVAILABLE',
      });
    }
  });

  // Shareable client questionnaires (Stage 3)
  mountQuestionnaireRoutes(app, { store: qnStore, config, ...(now ? { now } : {}) });

  // Cloud Version History, Client Approvals, Live Workspace & Secure Device Pairing (Round 3)
  mountCloudProjectRoutes(app, { store: cpStore, config });

  // 404 for unknown API routes
  app.use('/api', (_req, res) => {
    res.status(404).json({
      error: 'API route not found.',
      code: 'NOT_FOUND',
    });
  });

  // Serve built static frontend (dist/) + SPA fallback for non-API routes
  const indexHtmlPath = path.join(staticDir, 'index.html');
  // Client and owner pages carry private tokens: never index, cache or send a referrer.
  app.use((req, res, next) => {
    if (PRIVATE_PAGE.test(req.path)) {
      res.set('X-Robots-Tag', 'noindex, nofollow, noarchive');
      res.set('Cache-Control', 'no-store');
      res.set('Referrer-Policy', 'no-referrer');
    }
    next();
  });
  if (serveStatic && fs.existsSync(indexHtmlPath)) {
    app.use(express.static(staticDir, { index: 'index.html' }));
    app.use((req, res, next) => {
      if ((req.method !== 'GET' && req.method !== 'HEAD') || req.path.startsWith('/api')) {
        return next();
      }
      return res.sendFile(indexHtmlPath);
    });
  }

  // Consistent JSON error handler
  app.use((err, _req, res, _next) => {
    if (err?.type === 'entity.too.large') {
      return res.status(413).json({
        error: `Request payload exceeds limit (${config.jsonBodyLimit}).`,
        code: 'PAYLOAD_TOO_LARGE',
      });
    }
    if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
      return res.status(400).json({
        error: 'Malformed JSON in request body.',
        code: 'INVALID_JSON',
      });
    }
    const status = err?.status || 500;
    const code = err?.code || 'INTERNAL_ERROR';
    const message = status >= 500 ? 'Internal server error.' : err?.message || 'Request failed.';
    return res.status(status).json({ error: message, code });
  });

  return { app, config };
}
