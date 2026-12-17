/**
 * Express routes for Cloud Version History, Client Approval Workflow,
 * Client Live Workspace, and Secure Device Pairing (Round 3 Features 4, 5, 6, 7).
 *
 * Security:
 *  - Token-based access (32-byte random base64url tokens, SHA-256 hashed at rest).
 *  - Owner token (and approved, non-revoked device tokens) access /api/projects/owner/:token.
 *  - Client token accesses ONLY /api/workspace/:clientToken (strictly strips privateNotes & owner controls).
 *  - Pairing codes are 6-digit, 5-minute TTL, strictly rate-limited, and require explicit owner approval.
 *  - Every route sets X-Robots-Tag: noindex, nofollow and Cache-Control: no-store.
 */
import express from 'express';
import rateLimit from 'express-rate-limit';

const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;
const PAIR_CODE_RE = /^\d{6}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const NOT_FOUND = { error: 'Project or link was not found or has expired.', code: 'NOT_FOUND' };
const FORBIDDEN = { error: 'Only the primary project owner can perform this action.', code: 'FORBIDDEN' };
const DB_DOWN = { error: 'Cloud workspace is unavailable right now (database unavailable). Local editing still works.', code: 'DB_UNAVAILABLE' };

function noIndex(_req, res, next) {
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  res.setHeader('Cache-Control', 'no-store');
  next();
}

function makeLimiter({ windowMs, limit, message, global = false }) {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    ...(global ? { keyGenerator: () => 'global' } : {}),
    handler: (_req, res) => res.status(429).json({ error: message, code: 'RATE_LIMITED' }),
  });
}

function validateChainPayload(chain) {
  if (!chain || typeof chain !== 'object' || Array.isArray(chain)) {
    return 'Field "chain" must be a version chain object.';
  }
  if (typeof chain.requestText !== 'string' || !chain.requestText.trim()) {
    return 'Version chain must include non-empty "requestText".';
  }
  if (!Array.isArray(chain.versions) || chain.versions.length === 0) {
    return 'Version chain must include at least one version.';
  }
  if (chain.versions.length > 100) {
    return 'Version chain exceeds maximum of 100 versions.';
  }
  return null;
}

function cleanProgressUpdates(raw) {
  if (!Array.isArray(raw)) return [];
  return raw
    .slice(0, 30)
    .filter((u) => u && typeof u === 'object' && typeof u.text === 'string' && u.text.trim())
    .map((u) => ({
      id: typeof u.id === 'string' && u.id.trim() ? u.id.slice(0, 64) : `upd-${Date.now()}`,
      status: ['on_track', 'in_progress', 'needs_client', 'completed'].includes(u.status) ? u.status : 'in_progress',
      text: u.text.trim().slice(0, 400),
      createdAt: typeof u.createdAt === 'string' ? u.createdAt.slice(0, 40) : new Date().toISOString(),
    }));
}

export function mountCloudProjectRoutes(app, { store, config }) {
  const projectParser = express.json({ limit: config.cloudProjectBodyLimit || '512kb' });

  const writeLimiter = [
    makeLimiter({ windowMs: 3600000, limit: Number(config.cloudWritePerIp || 60), message: 'Too many cloud sync writes. Please try again shortly.' }),
    makeLimiter({ windowMs: 3600000, limit: Number(config.cloudWriteGlobal || 600), global: true, message: 'Cloud sync is busy right now. Please try again shortly.' }),
  ];

  const clientActionLimiter = [
    makeLimiter({ windowMs: 900000, limit: Number(config.clientActionPerIp || 20), message: 'Too many submissions. Please wait a few minutes.' }),
  ];

  // Strict brute-force protection for 6-digit pairing codes (both per-IP and global)
  const pairRequestLimiter = [
    makeLimiter({ windowMs: 900000, limit: Number(config.pairAttemptPerIp || 8), message: 'Too many pairing attempts. Wait 15 minutes and request a new code.' }),
    makeLimiter({ windowMs: 900000, limit: Number(config.pairAttemptGlobal || 60), global: true, message: 'Device pairing is busy right now. Please try again in a few minutes.' }),
  ];

  app.use(['/api/projects', '/api/workspace', '/api/pair'], noIndex);

  const withStore = (handler) => async (req, res) => {
    if (!store) return res.status(503).json(DB_DOWN);
    try {
      return await handler(req, res);
    } catch (err) {
      if (err?.code === '42P01') {
        return res.status(503).json({ error: 'Cloud workspace tables are not migrated yet.', code: 'DB_UNAVAILABLE' });
      }
      return res.status(503).json(DB_DOWN);
    }
  };

  // --- Feature 5: Cloud Version History ---

  app.post('/api/projects', ...writeLimiter, projectParser, withStore(async (req, res) => {
    const body = req.body;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return res.status(400).json({ error: 'Request body must be a JSON object.', code: 'INVALID_BODY' });
    }
    const title = typeof body.title === 'string' && body.title.trim() ? body.title.trim().slice(0, 140) : 'Untitled Project Brief';
    const chainErr = validateChainPayload(body.chain);
    if (chainErr) return res.status(400).json({ error: chainErr, code: 'INVALID_CHAIN' });
    const privateNotes = typeof body.privateNotes === 'string' ? body.privateNotes.slice(0, 4000) : '';
    const progressUpdates = cleanProgressUpdates(body.progressUpdates);

    const created = await store.createProject({
      title,
      chain: body.chain,
      privateNotes,
      progressUpdates,
      ttlDays: config.briefTtlDays || 30,
    });
    return res.status(201).json(created);
  }));

  app.get('/api/projects/owner/:token', withStore(async (req, res) => {
    const { token } = req.params;
    if (!TOKEN_RE.test(token)) return res.status(404).json(NOT_FOUND);
    const project = await store.getOwnerProject(token);
    if (!project) return res.status(404).json(NOT_FOUND);
    return res.json({ project });
  }));

  app.put('/api/projects/owner/:token', ...writeLimiter, projectParser, withStore(async (req, res) => {
    const { token } = req.params;
    if (!TOKEN_RE.test(token)) return res.status(404).json(NOT_FOUND);
    const body = req.body;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return res.status(400).json({ error: 'Request body must be a JSON object.', code: 'INVALID_BODY' });
    }
    if (body.chain !== undefined) {
      const chainErr = validateChainPayload(body.chain);
      if (chainErr) return res.status(400).json({ error: chainErr, code: 'INVALID_CHAIN' });
    }

    const expectedVersion =
      body.expectedVersion !== undefined && body.expectedVersion !== null ? Number(body.expectedVersion) : undefined;
    if (expectedVersion !== undefined && (!Number.isInteger(expectedVersion) || expectedVersion < 1)) {
      return res.status(400).json({ error: 'Invalid expectedVersion.', code: 'INVALID_VERSION' });
    }
    const expectedSyncSeq =
      body.expectedSyncSeq !== undefined && body.expectedSyncSeq !== null ? Number(body.expectedSyncSeq) : undefined;
    if (expectedSyncSeq !== undefined && (!Number.isInteger(expectedSyncSeq) || expectedSyncSeq < 1)) {
      return res.status(400).json({ error: 'Invalid expectedSyncSeq.', code: 'INVALID_VERSION' });
    }

    const result = await store.updateProject(token, {
      expectedVersion,
      expectedSyncSeq,
      title: typeof body.title === 'string' ? body.title.trim().slice(0, 140) : undefined,
      chain: body.chain,
      privateNotes: typeof body.privateNotes === 'string' ? body.privateNotes.slice(0, 4000) : undefined,
      progressUpdates: body.progressUpdates !== undefined ? cleanProgressUpdates(body.progressUpdates) : undefined,
    });

    if (!result.ok) {
      if (result.code === 'VERSION_CONFLICT') {
        return res.status(409).json({
          error: 'A newer version was saved from another device. Review the latest version before overwriting.',
          code: 'VERSION_CONFLICT',
          latest: result.latest,
        });
      }
      return res.status(404).json(NOT_FOUND);
    }
    return res.json({ project: result.project });
  }));

  app.post('/api/projects/owner/:token/ack-notifications', withStore(async (req, res) => {
    const { token } = req.params;
    if (!TOKEN_RE.test(token)) return res.status(404).json(NOT_FOUND);
    const ok = await store.ackNotifications(token);
    if (!ok) return res.status(404).json(NOT_FOUND);
    return res.json({ ok: true });
  }));

  app.delete('/api/projects/owner/:token', withStore(async (req, res) => {
    const { token } = req.params;
    if (!TOKEN_RE.test(token)) return res.status(404).json(NOT_FOUND);
    const result = await store.deleteProject(token);
    if (!result.ok) {
      if (result.code === 'FORBIDDEN') return res.status(403).json(FORBIDDEN);
      return res.status(404).json(NOT_FOUND);
    }
    return res.json({ deleted: true });
  }));

  // --- Feature 4: Client Approval Workflow ---

  app.post('/api/projects/owner/:token/request-approval', ...writeLimiter, withStore(async (req, res) => {
    const { token } = req.params;
    if (!TOKEN_RE.test(token)) return res.status(404).json(NOT_FOUND);
    const project = await store.requestApproval(token);
    if (!project) return res.status(404).json(NOT_FOUND);
    return res.json({ project });
  }));

  // --- Feature 6: Client Live Workspace (strictly client-safe projection) ---

  app.get('/api/workspace/:clientToken', withStore(async (req, res) => {
    const { clientToken } = req.params;
    if (!TOKEN_RE.test(clientToken)) return res.status(404).json(NOT_FOUND);
    const workspace = await store.getClientWorkspace(clientToken);
    if (!workspace) return res.status(404).json(NOT_FOUND);
    return res.json({ workspace });
  }));

  app.post('/api/workspace/:clientToken/approval', ...clientActionLimiter, projectParser, withStore(async (req, res) => {
    const { clientToken } = req.params;
    if (!TOKEN_RE.test(clientToken)) return res.status(404).json(NOT_FOUND);
    const body = req.body;
    const decision = body?.decision;
    if (decision !== 'acknowledged' && decision !== 'clarification_requested') {
      return res.status(400).json({ error: 'Decision must be "acknowledged" or "clarification_requested".', code: 'INVALID_DECISION' });
    }
    const clientName = typeof body?.clientName === 'string' ? body.clientName.trim().slice(0, 100) : '';
    const comment = typeof body?.comment === 'string' ? body.comment.trim().slice(0, 2000) : '';
    if (decision === 'clarification_requested' && !comment) {
      return res.status(400).json({ error: 'Please explain what needs clarification.', code: 'COMMENT_REQUIRED' });
    }
    const result = await store.recordClientApproval(clientToken, { decision, clientName, comment });
    if (!result) return res.status(404).json(NOT_FOUND);
    return res.status(201).json(result);
  }));

  app.post('/api/workspace/:clientToken/answers', ...clientActionLimiter, projectParser, withStore(async (req, res) => {
    const { clientToken } = req.params;
    if (!TOKEN_RE.test(clientToken)) return res.status(404).json(NOT_FOUND);
    const body = req.body;
    if (!Array.isArray(body?.answers) || body.answers.length === 0) {
      return res.status(400).json({ error: 'Provide at least one answer.', code: 'EMPTY_ANSWERS' });
    }
    const cleaned = body.answers
      .slice(0, 30)
      .filter((a) => a && typeof a === 'object' && typeof a.answer === 'string' && a.answer.trim())
      .map((a) => ({
        questionId: typeof a.questionId === 'string' ? a.questionId.slice(0, 80) : '',
        question: typeof a.question === 'string' ? a.question.trim().slice(0, 300) : '',
        decisionKey: typeof a.decisionKey === 'string' ? a.decisionKey.slice(0, 40) : null,
        answer: a.answer.trim().slice(0, 2000),
      }));
    if (cleaned.length === 0) {
      return res.status(400).json({ error: 'Provide at least one non-empty answer.', code: 'EMPTY_ANSWERS' });
    }
    const clientName = typeof body?.clientName === 'string' ? body.clientName.trim().slice(0, 100) : '';
    const result = await store.recordClientAnswers(clientToken, { answers: cleaned, clientName });
    if (!result) return res.status(404).json(NOT_FOUND);
    return res.status(201).json(result);
  }));

  // --- Feature 7: Secure Device Pairing (QR + 6-digit short-lived code + owner approval + revocation) ---

  app.post('/api/projects/owner/:token/pair/start', ...writeLimiter, withStore(async (req, res) => {
    const { token } = req.params;
    if (!TOKEN_RE.test(token)) return res.status(404).json(NOT_FOUND);
    const started = await store.startPairing(token);
    if (!started.ok) {
      if (started.code === 'FORBIDDEN') return res.status(403).json(FORBIDDEN);
      return res.status(404).json(NOT_FOUND);
    }
    return res.status(201).json({ pairId: started.pairId, code: started.code, expiresAt: started.expiresAt });
  }));

  app.post('/api/pair/request', ...pairRequestLimiter, projectParser, withStore(async (req, res) => {
    const code = String(req.body?.code || '').trim();
    if (!PAIR_CODE_RE.test(code)) {
      return res.status(400).json({ error: 'Enter a valid 6-digit pairing code.', code: 'INVALID_PAIR_CODE' });
    }
    const deviceName = typeof req.body?.deviceName === 'string' && req.body.deviceName.trim()
      ? req.body.deviceName.trim().slice(0, 80)
      : 'Secondary Device';
    const requested = await store.requestPairing({ code, deviceName });
    if (!requested) {
      return res.status(404).json({ error: 'Pairing code is invalid or expired.', code: 'PAIR_NOT_FOUND' });
    }
    return res.status(201).json(requested);
  }));

  app.post('/api/projects/owner/:token/pair/:pairId/decision', ...writeLimiter, projectParser, withStore(async (req, res) => {
    const { token, pairId } = req.params;
    if (!TOKEN_RE.test(token) || !UUID_RE.test(pairId)) return res.status(404).json(NOT_FOUND);
    const approve = Boolean(req.body?.approve);
    const result = await store.decidePairing(token, pairId, { approve });
    if (!result.ok) {
      if (result.code === 'FORBIDDEN') return res.status(403).json(FORBIDDEN);
      const status = result.code === 'PAIR_EXPIRED' ? 410 : result.code === 'INVALID_STATE' ? 409 : 404;
      return res.status(status).json({ error: 'Could not update pairing request.', code: result.code });
    }
    return res.json(result);
  }));

  app.post('/api/pair/claim', ...clientActionLimiter, projectParser, withStore(async (req, res) => {
    const pairId = String(req.body?.pairId || '');
    const claimSecret = String(req.body?.claimSecret || '');
    if (!UUID_RE.test(pairId) || !TOKEN_RE.test(claimSecret)) {
      return res.status(404).json({ error: 'Pairing session not found.', code: 'NOT_FOUND' });
    }
    const result = await store.claimPairing({ pairId, claimSecret });
    if (!result.ok) {
      const status = result.code === 'PAIR_EXPIRED' ? 410 : result.code === 'ALREADY_CLAIMED' ? 409 : 404;
      return res.status(status).json({ error: 'Pairing session is no longer active.', code: result.code });
    }
    return res.json(result);
  }));

  app.post('/api/projects/owner/:token/devices/:deviceId/revoke', ...writeLimiter, withStore(async (req, res) => {
    const { token, deviceId } = req.params;
    if (!TOKEN_RE.test(token) || !UUID_RE.test(deviceId)) return res.status(404).json(NOT_FOUND);
    const result = await store.revokeDevice(token, deviceId);
    if (!result.ok) {
      if (result.code === 'FORBIDDEN') return res.status(403).json(FORBIDDEN);
      return res.status(404).json(NOT_FOUND);
    }
    return res.json({ revoked: true });
  }));
}
