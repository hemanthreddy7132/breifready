/**
 * Shareable client questionnaire API (Stage 3).
 *
 *   POST   /api/questionnaires              create  -> clientToken + ownerToken (shown once)
 *   GET    /api/q/:token                    client: questions to answer
 *   POST   /api/q/:token/answers            client: submit once
 *   GET    /api/owner/:token                owner: status + answers
 *   POST   /api/owner/:token/reopen         owner: allow one more submission
 *   POST   /api/owner/:token/revoke         owner: close the client link
 *   DELETE /api/owner/:token                owner: delete questionnaire and answers
 *
 * Tokens: 32 random bytes (base64url, 43 chars). Only SHA-256 hashes are stored; rows are looked
 * up by hash and the hash is compared again in constant time. Unknown or malformed tokens get the
 * same generic 404. Bodies and tokens are never logged.
 */
import crypto from 'node:crypto';
import express from 'express';
import rateLimit from 'express-rate-limit';
import { FIXED_DECISIONS } from '../src/data/decisionList.js';
import { QUESTIONNAIRE_LIMITS as LIMITS, cleanQuestionnaireText } from '../src/engine/questionnaireLimits.js';

const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;
const DECISION_KEYS = new Set(FIXED_DECISIONS.map((d) => d.key));
const DAY_MS = 86_400_000;

export const generateQuestionnaireToken = () => crypto.randomBytes(32).toString('base64url');
export const hashQuestionnaireToken = (token) => crypto.createHash('sha256').update(String(token), 'utf8').digest();

const NOT_FOUND = { error: 'This questionnaire link is not valid. Check that you copied the whole link.', code: 'NOT_FOUND' };
const DB_DOWN = { error: 'Questionnaires are unavailable right now (the database cannot be reached). Please try again later.', code: 'DB_UNAVAILABLE' };

const bad = (code, error, status = 400) => ({ ok: false, status, code, error });

export function questionnaireStatus(row, now = Date.now()) {
  if (row.revokedAt) return 'revoked';
  if (Date.parse(row.expiresAt) <= now) return 'expired';
  if (row.answeredAt) return 'answered';
  return 'waiting';
}

export function validateCreateQuestionnaireBody(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return bad('INVALID_BODY', 'Request body must be a JSON object.');

  if (typeof body.title !== 'string') return bad('INVALID_TITLE', 'Field "title" must be a string.');
  const title = cleanQuestionnaireText(body.title, { singleLine: true });
  if (!title) return bad('INVALID_TITLE', 'Give the questionnaire a short title.');
  if (title.length > LIMITS.titleMax) return bad('TITLE_TOO_LONG', `Title must be at most ${LIMITS.titleMax} characters.`);

  let note = null;
  if (body.note !== undefined && body.note !== null) {
    if (typeof body.note !== 'string') return bad('INVALID_NOTE', 'Field "note" must be a string.');
    note = cleanQuestionnaireText(body.note) || null;
    if (note && note.length > LIMITS.noteMax) return bad('NOTE_TOO_LONG', `Note must be at most ${LIMITS.noteMax} characters.`);
  }

  if (!Array.isArray(body.questions) || body.questions.length === 0) return bad('INVALID_QUESTIONS', 'Add at least one question.');
  if (body.questions.length > LIMITS.questionsMax) return bad('TOO_MANY_QUESTIONS', `At most ${LIMITS.questionsMax} questions.`);
  const questions = [];
  for (const [i, q] of body.questions.entries()) {
    if (!q || typeof q !== 'object' || typeof q.text !== 'string') return bad('INVALID_QUESTIONS', `Question ${i + 1} must have text.`);
    const text = cleanQuestionnaireText(q.text);
    if (!text) return bad('INVALID_QUESTIONS', `Question ${i + 1} is empty.`);
    if (text.length > LIMITS.questionMax) return bad('QUESTION_TOO_LONG', `Question ${i + 1} is longer than ${LIMITS.questionMax} characters.`);
    const decisionKey = q.decisionKey === undefined || q.decisionKey === null ? null : q.decisionKey;
    if (decisionKey !== null && !DECISION_KEYS.has(decisionKey)) return bad('INVALID_QUESTIONS', `Question ${i + 1} has an unknown decision.`);
    questions.push({ id: `q${i + 1}`, text, decisionKey });
  }

  const days = body.expiresInDays === undefined ? LIMITS.defaultExpiryDays : body.expiresInDays;
  if (!LIMITS.expiryDays.includes(days)) return bad('INVALID_EXPIRY', `Expiry must be one of ${LIMITS.expiryDays.join(', ')} days.`);

  return { ok: true, data: { title, note, questions, expiresInDays: days } };
}

export function validateSubmitAnswersBody(body, questions) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return bad('INVALID_BODY', 'Request body must be a JSON object.');
  if (!Array.isArray(body.answers)) return bad('INVALID_ANSWERS', 'Field "answers" must be a list.');
  if (body.answers.length > questions.length) return bad('INVALID_ANSWERS', 'There are more answers than questions.');
  const known = new Set(questions.map((q) => q.id));
  const byId = new Map();
  for (const a of body.answers) {
    if (!a || typeof a !== 'object' || typeof a.id !== 'string' || !known.has(a.id)) return bad('INVALID_ANSWERS', 'An answer refers to an unknown question.');
    if (byId.has(a.id)) return bad('INVALID_ANSWERS', 'A question was answered twice.');
    if (a.answer !== undefined && a.answer !== null && typeof a.answer !== 'string') return bad('INVALID_ANSWERS', 'Answers must be text.');
    const answer = cleanQuestionnaireText(a.answer || '');
    if (answer.length > LIMITS.answerMax) return bad('ANSWER_TOO_LONG', `Each answer can be at most ${LIMITS.answerMax.toLocaleString('en-US')} characters.`, 413);
    byId.set(a.id, answer);
  }
  const answers = questions.map((q) => ({ id: q.id, answer: byId.get(q.id) || '' }));
  if (!answers.some((a) => a.answer)) return bad('EMPTY_SUBMISSION', 'Answer at least one question before sending (you can skip the others).');
  return { ok: true, answers };
}

function noIndex(_req, res, next) {
  res.set('X-Robots-Tag', 'noindex, nofollow, noarchive');
  res.set('Cache-Control', 'no-store');
  res.set('Referrer-Policy', 'no-referrer');
  next();
}

function limiter({ windowMs, limit, global = false, message }) {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    ...(global ? { keyGenerator: () => 'global' } : {}),
    handler: (_req, res) => res.status(429).json({ error: message, code: 'RATE_LIMITED' }),
  });
}

/**
 * Mounts the questionnaire routes. `store` may be null (no database): every route then answers 503,
 * and the rest of the app keeps working.
 */
export function mountQuestionnaireRoutes(app, { store, config, now = () => Date.now() }) {
  const createLimits = [
    limiter({ windowMs: config.qnCreateWindowMs, limit: config.qnCreatePerIp, message: 'Too many questionnaires created from this network. Please try again later.' }),
    limiter({ windowMs: config.qnCreateWindowMs, limit: config.qnCreateGlobal, global: true, message: 'Questionnaire creation is busy right now. Please try again later.' }),
  ];
  const submitLimits = [
    limiter({ windowMs: config.qnSubmitWindowMs, limit: config.qnSubmitPerIp, message: 'Too many submissions from this network. Please wait a few minutes and try again.' }),
    limiter({ windowMs: config.qnSubmitWindowMs, limit: config.qnSubmitGlobal, global: true, message: 'Too many submissions right now. Please wait a few minutes and try again.' }),
  ];
  // Answers can be longer than other bodies: their own parser and limit (the global parser skips this path).
  const answersParser = express.json({ limit: config.qnAnswersBodyLimit });

  app.use(['/api/questionnaires', '/api/q', '/api/owner'], noIndex);

  const withStore = (handler) => async (req, res) => {
    if (!store) return res.status(503).json(DB_DOWN);
    try {
      return await handler(req, res);
    } catch (err) {
      if (err?.code === '42P01') {
        return res.status(503).json({ error: 'Questionnaires are not set up on this server yet.', code: 'DB_UNAVAILABLE' });
      }
      return res.status(503).json(DB_DOWN);
    }
  };

  /** Looks a token up by hash and re-checks the hash in constant time. */
  const lookup = async (token, kind) => {
    if (typeof token !== 'string' || !TOKEN_RE.test(token)) return null;
    const hash = hashQuestionnaireToken(token);
    const row = kind === 'client' ? await store.findByClientHash(hash) : await store.findByOwnerHash(hash);
    if (!row) return null;
    const stored = kind === 'client' ? row.clientHash : row.ownerHash;
    if (!Buffer.isBuffer(stored) || stored.length !== hash.length || !crypto.timingSafeEqual(stored, hash)) return null;
    return { row, hash };
  };

  const clientStateError = (row) => {
    const status = questionnaireStatus(row, now());
    if (status === 'revoked') return [410, { error: 'This questionnaire was closed by the person who sent it.', code: 'REVOKED' }];
    if (status === 'expired') return [410, { error: 'This questionnaire link has expired.', code: 'EXPIRED' }];
    if (status === 'answered') return [409, { error: 'Answers for this questionnaire were already sent. Thank you!', code: 'ALREADY_SUBMITTED' }];
    return null;
  };

  app.post(
    '/api/questionnaires',
    ...createLimits,
    withStore(async (req, res) => {
      const v = validateCreateQuestionnaireBody(req.body);
      if (!v.ok) return res.status(v.status).json({ error: v.error, code: v.code });
      const clientToken = generateQuestionnaireToken();
      const ownerToken = generateQuestionnaireToken();
      const expiresAt = new Date(now() + v.data.expiresInDays * DAY_MS).toISOString();
      const created = await store.create({
        clientHash: hashQuestionnaireToken(clientToken),
        ownerHash: hashQuestionnaireToken(ownerToken),
        title: v.data.title,
        note: v.data.note,
        questions: v.data.questions,
        expiresAt,
      });
      return res.status(201).json({
        clientToken,
        ownerToken,
        clientPath: `/q/${clientToken}`,
        ownerPath: `/owner/${ownerToken}`,
        createdAt: created.createdAt,
        expiresAt: created.expiresAt,
        questionCount: v.data.questions.length,
      });
    })
  );

  app.get(
    '/api/q/:token',
    withStore(async (req, res) => {
      const found = await lookup(req.params.token, 'client');
      if (!found) return res.status(404).json(NOT_FOUND);
      const stateError = clientStateError(found.row);
      if (stateError) return res.status(stateError[0]).json(stateError[1]);
      const { row } = found;
      // Only what the client needs: never decision keys, answers or anything about the request.
      return res.json({
        title: row.title,
        note: row.note,
        questions: row.questions.map((q) => ({ id: q.id, text: q.text })),
        expiresAt: row.expiresAt,
        retentionDays: config.qnRetentionDays,
        limits: { answerMax: LIMITS.answerMax },
      });
    })
  );

  app.post(
    '/api/q/:token/answers',
    ...submitLimits,
    answersParser,
    withStore(async (req, res) => {
      const found = await lookup(req.params.token, 'client');
      if (!found) return res.status(404).json(NOT_FOUND);
      const stateError = clientStateError(found.row);
      if (stateError) return res.status(stateError[0]).json(stateError[1]);

      // Honeypot: people never see this field. Pretend success, store nothing.
      if (req.body && typeof req.body === 'object' && typeof req.body.website === 'string' && req.body.website.trim()) {
        return res.status(201).json({ submitted: true, submittedAt: new Date(now()).toISOString() });
      }

      const v = validateSubmitAnswersBody(req.body, found.row.questions);
      if (!v.ok) return res.status(v.status).json({ error: v.error, code: v.code });

      const result = await store.submit(found.hash, v.answers);
      if (!result.ok) {
        // Lost a race (double submit, revoked, deleted or expired meanwhile): report the current state.
        const again = await lookup(req.params.token, 'client');
        if (!again) return res.status(404).json(NOT_FOUND);
        const err = clientStateError(again.row) || [409, { error: 'Answers for this questionnaire were already sent. Thank you!', code: 'ALREADY_SUBMITTED' }];
        return res.status(err[0]).json(err[1]);
      }
      return res.status(201).json({ submitted: true, submittedAt: result.submittedAt });
    })
  );

  app.get(
    '/api/owner/:token',
    withStore(async (req, res) => {
      const found = await lookup(req.params.token, 'owner');
      if (!found) return res.status(404).json(NOT_FOUND);
      const { row } = found;
      return res.json({
        title: row.title,
        note: row.note,
        status: questionnaireStatus(row, now()),
        createdAt: row.createdAt,
        expiresAt: row.expiresAt,
        answeredAt: row.answeredAt,
        revokedAt: row.revokedAt,
        reopenedCount: row.reopenedCount,
        questions: row.questions,
        answers: row.answers,
        submittedAt: row.submittedAt,
        retentionDays: config.qnRetentionDays,
      });
    })
  );

  app.post(
    '/api/owner/:token/reopen',
    withStore(async (req, res) => {
      const found = await lookup(req.params.token, 'owner');
      if (!found) return res.status(404).json(NOT_FOUND);
      const status = questionnaireStatus(found.row, now());
      if (status !== 'answered' || !(await store.reopen(found.hash))) {
        return res.status(409).json({ error: `Only an answered questionnaire can be reopened (this one is ${status}).`, code: 'NOT_REOPENABLE', status });
      }
      return res.json({ reopened: true });
    })
  );

  app.post(
    '/api/owner/:token/revoke',
    withStore(async (req, res) => {
      const found = await lookup(req.params.token, 'owner');
      if (!found) return res.status(404).json(NOT_FOUND);
      await store.revoke(found.hash);
      return res.json({ revoked: true });
    })
  );

  app.delete(
    '/api/owner/:token',
    withStore(async (req, res) => {
      const found = await lookup(req.params.token, 'owner');
      if (!found) return res.status(404).json(NOT_FOUND);
      await store.remove(found.hash);
      return res.json({ deleted: true });
    })
  );
}
