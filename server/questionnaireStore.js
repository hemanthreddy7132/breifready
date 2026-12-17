/**
 * Questionnaire storage (Stage 3).
 *
 * Two implementations share one interface:
 *   - createPgQuestionnaireStore(pool)   production (migration 002)
 *   - createMemoryQuestionnaireStore()   tests and the local e2e server only (never used by server/index.js)
 *
 * Every lookup is by SHA-256 hash of a token; tokens themselves are never stored.
 * Rows are returned as:
 *   { id, clientHash, ownerHash, title, note, questions, createdAt, expiresAt, answeredAt, revokedAt,
 *     reopenedCount, answers, submittedAt }   (answers/submittedAt: latest submission or null)
 */

const iso = (v) => (v ? new Date(v).toISOString() : null);

function rowFromPg(r) {
  if (!r) return null;
  return {
    id: String(r.id),
    clientHash: Buffer.from(r.client_token_hash),
    ownerHash: Buffer.from(r.owner_token_hash),
    title: r.title,
    note: r.note,
    questions: r.questions_json,
    createdAt: iso(r.created_at),
    expiresAt: iso(r.expires_at),
    answeredAt: iso(r.answered_at),
    revokedAt: iso(r.revoked_at),
    reopenedCount: Number(r.reopened_count || 0),
    answers: r.answers_json ?? null,
    submittedAt: iso(r.submitted_at),
  };
}

const SELECT_WITH_LATEST = `
  SELECT q.*, a.answers_json, a.submitted_at
  FROM questionnaires q
  LEFT JOIN LATERAL (
    SELECT answers_json, submitted_at FROM questionnaire_answers
    WHERE questionnaire_id = q.id ORDER BY submitted_at DESC, id DESC LIMIT 1
  ) a ON TRUE
`;

export function createPgQuestionnaireStore(pool) {
  return {
    kind: 'postgres',
    async health() {
      if (!pool) return { available: false, reason: 'DATABASE_URL not configured' };
      try {
        const { rows } = await pool.query(`SELECT to_regclass('public.questionnaires') AS t, to_regclass('public.questionnaire_answers') AS a`);
        if (!rows[0]?.t || !rows[0]?.a) return { available: false, reason: 'Database migration 002 has not been run' };
        return { available: true };
      } catch (err) {
        return { available: false, reason: err?.code || 'Database unreachable' };
      }
    },
    async create({ clientHash, ownerHash, title, note, questions, expiresAt }) {
      const { rows } = await pool.query(
        `INSERT INTO questionnaires (client_token_hash, owner_token_hash, title, note, questions_json, expires_at)
         VALUES ($1, $2, $3, $4, $5::jsonb, $6::timestamptz)
         RETURNING id, created_at, expires_at`,
        [clientHash, ownerHash, title, note, JSON.stringify(questions), expiresAt]
      );
      return { id: String(rows[0].id), createdAt: iso(rows[0].created_at), expiresAt: iso(rows[0].expires_at) };
    },
    async findByClientHash(hash) {
      const { rows } = await pool.query(`${SELECT_WITH_LATEST} WHERE q.client_token_hash = $1 LIMIT 1`, [hash]);
      return rowFromPg(rows[0]);
    },
    async findByOwnerHash(hash) {
      const { rows } = await pool.query(`${SELECT_WITH_LATEST} WHERE q.owner_token_hash = $1 LIMIT 1`, [hash]);
      return rowFromPg(rows[0]);
    },
    /** Atomic: claims the open questionnaire and stores the answers in one statement. */
    async submit(clientHash, answers) {
      const { rows } = await pool.query(
        `WITH claimed AS (
           UPDATE questionnaires SET answered_at = NOW()
           WHERE client_token_hash = $1 AND answered_at IS NULL AND revoked_at IS NULL AND expires_at > NOW()
           RETURNING id
         )
         INSERT INTO questionnaire_answers (questionnaire_id, answers_json)
         SELECT id, $2::jsonb FROM claimed
         RETURNING submitted_at`,
        [clientHash, JSON.stringify(answers)]
      );
      return rows[0] ? { ok: true, submittedAt: iso(rows[0].submitted_at) } : { ok: false };
    },
    async reopen(ownerHash) {
      const { rowCount } = await pool.query(
        `UPDATE questionnaires SET answered_at = NULL, reopened_count = reopened_count + 1
         WHERE owner_token_hash = $1 AND answered_at IS NOT NULL AND revoked_at IS NULL AND expires_at > NOW()`,
        [ownerHash]
      );
      return rowCount > 0;
    },
    async revoke(ownerHash) {
      const { rowCount } = await pool.query(
        `UPDATE questionnaires SET revoked_at = NOW() WHERE owner_token_hash = $1 AND revoked_at IS NULL`,
        [ownerHash]
      );
      return rowCount > 0;
    },
    async remove(ownerHash) {
      const { rowCount } = await pool.query(`DELETE FROM questionnaires WHERE owner_token_hash = $1`, [ownerHash]);
      return rowCount > 0;
    },
    /** Deletes questionnaires (and, by cascade, their answers) expired more than `retentionDays` ago. */
    async cleanupExpired(retentionDays = 7) {
      const { rowCount } = await pool.query(
        `DELETE FROM questionnaires WHERE expires_at <= NOW() - make_interval(days => $1::int)`,
        [retentionDays]
      );
      return rowCount || 0;
    },
  };
}

/** In-memory store with the same behaviour. `now` is injectable so tests can move the clock. */
export function createMemoryQuestionnaireStore({ now = () => Date.now(), failing = false } = {}) {
  const rows = new Map(); // id -> row
  const answers = []; // { questionnaireId, answers, submittedAt }
  let nextId = 1;
  const state = { failing };
  const guard = () => {
    if (state.failing) {
      const err = new Error('database unavailable');
      err.code = 'ECONNREFUSED';
      throw err;
    }
  };
  const findBy = (field, hash) => [...rows.values()].find((r) => Buffer.compare(r[field], hash) === 0) || null;
  const withLatest = (r) => {
    if (!r) return null;
    const latest = answers.filter((a) => a.questionnaireId === r.id).at(-1);
    return { ...r, questions: structuredClone(r.questions), answers: latest ? structuredClone(latest.answers) : null, submittedAt: latest?.submittedAt || null };
  };
  const open = (r) => r && !r.answeredAt && !r.revokedAt && Date.parse(r.expiresAt) > now();

  return {
    kind: 'memory',
    /** Test hook: simulate the database going down or coming back. */
    setFailing(value) {
      state.failing = Boolean(value);
    },
    _rows: rows,
    _answers: answers,
    async health() {
      return state.failing ? { available: false, reason: 'ECONNREFUSED' } : { available: true };
    },
    async create({ clientHash, ownerHash, title, note, questions, expiresAt }) {
      guard();
      if (findBy('clientHash', clientHash) || findBy('ownerHash', ownerHash)) throw Object.assign(new Error('duplicate'), { code: '23505' });
      const id = String(nextId++);
      const row = { id, clientHash: Buffer.from(clientHash), ownerHash: Buffer.from(ownerHash), title, note, questions: structuredClone(questions), createdAt: new Date(now()).toISOString(), expiresAt: new Date(expiresAt).toISOString(), answeredAt: null, revokedAt: null, reopenedCount: 0 };
      rows.set(id, row);
      return { id, createdAt: row.createdAt, expiresAt: row.expiresAt };
    },
    async findByClientHash(hash) {
      guard();
      return withLatest(findBy('clientHash', hash));
    },
    async findByOwnerHash(hash) {
      guard();
      return withLatest(findBy('ownerHash', hash));
    },
    async submit(clientHash, submitted) {
      guard();
      const r = findBy('clientHash', clientHash);
      if (!open(r)) return { ok: false };
      r.answeredAt = new Date(now()).toISOString();
      const submittedAt = r.answeredAt;
      answers.push({ questionnaireId: r.id, answers: structuredClone(submitted), submittedAt });
      return { ok: true, submittedAt };
    },
    async reopen(ownerHash) {
      guard();
      const r = findBy('ownerHash', ownerHash);
      if (!r || !r.answeredAt || r.revokedAt || Date.parse(r.expiresAt) <= now()) return false;
      r.answeredAt = null;
      r.reopenedCount += 1;
      return true;
    },
    async revoke(ownerHash) {
      guard();
      const r = findBy('ownerHash', ownerHash);
      if (!r || r.revokedAt) return false;
      r.revokedAt = new Date(now()).toISOString();
      return true;
    },
    async remove(ownerHash) {
      guard();
      const r = findBy('ownerHash', ownerHash);
      if (!r) return false;
      rows.delete(r.id);
      for (let i = answers.length - 1; i >= 0; i -= 1) if (answers[i].questionnaireId === r.id) answers.splice(i, 1);
      return true;
    },
    async cleanupExpired(retentionDays = 7) {
      guard();
      const cutoff = now() - retentionDays * 86_400_000;
      let n = 0;
      for (const r of [...rows.values()]) {
        if (Date.parse(r.expiresAt) <= cutoff) {
          rows.delete(r.id);
          for (let i = answers.length - 1; i >= 0; i -= 1) if (answers[i].questionnaireId === r.id) answers.splice(i, 1);
          n += 1;
        }
      }
      return n;
    },
  };
}
