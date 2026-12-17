/**
 * Storage for Cloud Version History, Client Approvals, Live Workspace, and Secure Device Pairing.
 * Provides both PostgreSQL (`createPgCloudProjectStore`) and in-memory (`createMemoryCloudProjectStore`)
 * implementations with identical semantics, constant-time SHA-256 token verification, role enforcement,
 * zero plaintext token storage, and optimistic concurrency control.
 */
import crypto from 'node:crypto';

const DAY_MS = 86_400_000;
const PAIR_TTL_MS = 5 * 60 * 1000; // 5-minute short-lived pairing code

export const generateToken = () => crypto.randomBytes(32).toString('base64url');
export const hashSecret = (val) => crypto.createHash('sha256').update(String(val), 'utf8').digest();
export const generateSixDigitCode = () => String(crypto.randomInt(100000, 1000000));

const sameHash = (a, b) => Buffer.isBuffer(a) && Buffer.isBuffer(b) && a.length === b.length && crypto.timingSafeEqual(a, b);
const clone = (x) => JSON.parse(JSON.stringify(x));

function sanitizeClientItems(items) {
  if (!Array.isArray(items)) return [];
  return items
    .filter((it) => it && typeof it === 'object' && it.source !== 'ai-rejected')
    .map((it) => ({
      id: it.id,
      label: it.label,
      title: it.title,
      quote: it.quote || '',
      note: it.note || '',
      question: it.question || '',
      priority: it.priority || 'medium',
      category: it.category || '',
      decisionKey: it.decisionKey ?? null,
      verified: it.verified ?? null,
      ...(it.newScope ? { newScope: true } : {}),
    }));
}

function toOwnerDto(row, approvals, devices, pendingPairings, accessRole) {
  return {
    id: row.id,
    title: row.title,
    latestVersion: row.latest_version,
    syncSeq: row.sync_seq ?? 1,
    approvalStatus: row.approval_status,
    approvedVersion: row.approved_version,
    chain: row.chain_json,
    privateNotes: row.private_notes || '',
    progressUpdates: row.progress_updates_json || [],
    clientAnswers: row.client_answers_json || [],
    ownerUnreadEvents: row.owner_unread_events || 0,
    approvals: approvals || [],
    pairedDevices: (devices || []).map((d) => ({
      id: d.id,
      deviceName: d.device_name,
      createdAt: d.created_at,
      lastSeenAt: d.last_seen_at,
      revokedAt: d.revoked_at || null,
    })),
    pendingPairings: (pendingPairings || []).map((p) => ({
      id: p.id,
      status: p.status,
      requestedDeviceName: p.requested_device_name || '',
      createdAt: p.created_at,
      expiresAt: p.expires_at,
    })),
    accessRole,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    expiresAt: row.expires_at,
  };
}

/**
 * Strictly client-safe projection:
 * - NEVER includes privateNotes, tokens, pairedDevices, or pendingPairings.
 * - Filters out ai-rejected items and strips rejectedQuote/validationError/internal fields.
 */
function toClientDto(row, approvals) {
  const chain = row.chain_json || {};
  const versions = Array.isArray(chain.versions) ? chain.versions : [];
  const latest = versions[versions.length - 1] || null;
  const staleApproval =
    row.approval_status === 'approved' &&
    row.approved_version !== null &&
    row.approved_version !== row.latest_version;

  return {
    id: row.id,
    title: row.title,
    latestVersion: row.latest_version,
    approvalStatus: staleApproval ? 'pending_approval' : row.approval_status,
    approvedVersion: row.approved_version,
    staleApproval,
    latestSnapshot: latest
      ? {
          number: latest.number,
          label: latest.label,
          createdAt: latest.createdAt,
          decisions: latest.decisions || [],
          items: sanitizeClientItems(latest.items),
          manualEdits: latest.manualEdits || null,
        }
      : null,
    versionCount: versions.length,
    progressUpdates: row.progress_updates_json || [],
    clientAnswers: row.client_answers_json || [],
    approvals: approvals || [],
    updatedAt: row.updated_at,
    expiresAt: row.expires_at,
  };
}

export function createMemoryCloudProjectStore({ now = () => Date.now() } = {}) {
  const projects = new Map();
  const approvalsByProject = new Map();
  const devicesByProject = new Map();
  const pairingsById = new Map();

  const findByOwnerOrDevice = (token) => {
    const hash = hashSecret(token);
    const tNow = now();
    for (const p of projects.values()) {
      if (Date.parse(p.expires_at) <= tNow) continue;
      if (sameHash(p.owner_token_hash, hash)) return { project: p, role: 'owner', device: null };
      const devices = devicesByProject.get(p.id) || [];
      for (const d of devices) {
        if (!d.revoked_at && sameHash(d.device_token_hash, hash)) {
          d.last_seen_at = new Date(tNow).toISOString();
          return { project: p, role: 'paired_device', device: d };
        }
      }
    }
    return null;
  };

  const findByClient = (token) => {
    const hash = hashSecret(token);
    const tNow = now();
    for (const p of projects.values()) {
      if (Date.parse(p.expires_at) <= tNow) continue;
      if (sameHash(p.client_token_hash, hash)) return p;
    }
    return null;
  };

  const getPendingPairings = (projectId) => {
    const tNow = now();
    return [...pairingsById.values()]
      .filter((s) => s.project_id === projectId && Date.parse(s.expires_at) > tNow && (s.status === 'open' || s.status === 'pending_approval'))
      .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  };

  return {
    async health() {
      return { available: true };
    },

    async createProject({ title, chain, privateNotes = '', progressUpdates = [], ttlDays = 30 }) {
      const id = crypto.randomUUID();
      const ownerToken = generateToken();
      const clientToken = generateToken();
      const ts = new Date(now()).toISOString();
      const expiresAt = new Date(now() + ttlDays * DAY_MS).toISOString();
      const latestVersion = Array.isArray(chain?.versions) && chain.versions.length ? chain.versions[chain.versions.length - 1].number : 1;

      const row = {
        id,
        owner_token_hash: hashSecret(ownerToken),
        client_token_hash: hashSecret(clientToken),
        title,
        latest_version: latestVersion,
        sync_seq: 1,
        approval_status: 'draft',
        approved_version: null,
        chain_json: clone(chain),
        private_notes: privateNotes,
        progress_updates_json: clone(progressUpdates),
        client_answers_json: [],
        owner_unread_events: 0,
        created_at: ts,
        updated_at: ts,
        expires_at: expiresAt,
      };
      projects.set(id, row);
      approvalsByProject.set(id, []);
      devicesByProject.set(id, []);
      return {
        ownerToken,
        clientToken,
        project: toOwnerDto(row, [], [], [], 'owner'),
      };
    },

    async getOwnerProject(token) {
      const found = findByOwnerOrDevice(token);
      if (!found) return null;
      const { project, role } = found;
      return toOwnerDto(
        project,
        clone(approvalsByProject.get(project.id) || []),
        clone(devicesByProject.get(project.id) || []),
        clone(getPendingPairings(project.id)),
        role
      );
    },

    async updateProject(token, { expectedVersion, expectedSyncSeq, title, chain, privateNotes, progressUpdates }) {
      const found = findByOwnerOrDevice(token);
      if (!found) return { ok: false, code: 'NOT_FOUND' };
      const { project, role } = found;

      const versionMismatch =
        expectedVersion !== undefined && expectedVersion !== null && Number(expectedVersion) !== project.latest_version;
      const syncMismatch =
        expectedSyncSeq !== undefined && expectedSyncSeq !== null && Number(expectedSyncSeq) !== project.sync_seq;

      if (versionMismatch || syncMismatch) {
        return {
          ok: false,
          code: 'VERSION_CONFLICT',
          latest: toOwnerDto(
            project,
            clone(approvalsByProject.get(project.id) || []),
            clone(devicesByProject.get(project.id) || []),
            clone(getPendingPairings(project.id)),
            role
          ),
        };
      }

      if (typeof title === 'string' && title.trim()) project.title = title.trim();

      const chainChanged = chain !== undefined && JSON.stringify(chain) !== JSON.stringify(project.chain_json);
      if (chainChanged) {
        project.chain_json = clone(chain);
        const chainLatest = Array.isArray(chain.versions) && chain.versions.length
          ? chain.versions[chain.versions.length - 1].number
          : project.latest_version;
        project.latest_version = Math.max(project.latest_version + 1, chainLatest);
        if (project.approval_status === 'approved' && project.approved_version !== project.latest_version) {
          project.approval_status = 'pending_approval';
        }
      }

      if (typeof privateNotes === 'string') project.private_notes = privateNotes;
      if (Array.isArray(progressUpdates)) project.progress_updates_json = clone(progressUpdates);
      project.sync_seq += 1;
      project.updated_at = new Date(now()).toISOString();

      return {
        ok: true,
        project: toOwnerDto(
          project,
          clone(approvalsByProject.get(project.id) || []),
          clone(devicesByProject.get(project.id) || []),
          clone(getPendingPairings(project.id)),
          role
        ),
      };
    },

    async requestApproval(token) {
      const found = findByOwnerOrDevice(token);
      if (!found) return null;
      const { project, role } = found;
      project.approval_status = 'pending_approval';
      project.sync_seq += 1;
      project.updated_at = new Date(now()).toISOString();
      return toOwnerDto(
        project,
        clone(approvalsByProject.get(project.id) || []),
        clone(devicesByProject.get(project.id) || []),
        clone(getPendingPairings(project.id)),
        role
      );
    },

    async ackNotifications(token) {
      const found = findByOwnerOrDevice(token);
      if (!found) return null;
      found.project.owner_unread_events = 0;
      return { ok: true };
    },

    async deleteProject(token) {
      const found = findByOwnerOrDevice(token);
      if (!found) return { ok: false, code: 'NOT_FOUND' };
      if (found.role !== 'owner') return { ok: false, code: 'FORBIDDEN' };
      const id = found.project.id;
      projects.delete(id);
      approvalsByProject.delete(id);
      devicesByProject.delete(id);
      for (const [pid, s] of pairingsById.entries()) {
        if (s.project_id === id) pairingsById.delete(pid);
      }
      return { ok: true };
    },

    async getClientWorkspace(clientToken) {
      const project = findByClient(clientToken);
      if (!project) return null;
      return toClientDto(project, clone(approvalsByProject.get(project.id) || []));
    },

    async recordClientApproval(clientToken, { decision, clientName = '', comment = '' }) {
      const project = findByClient(clientToken);
      if (!project) return null;
      const ts = new Date(now()).toISOString();
      const event = {
        id: crypto.randomUUID(),
        versionNumber: project.latest_version,
        decision,
        clientName,
        comment,
        createdAt: ts,
      };
      const list = approvalsByProject.get(project.id) || [];
      list.unshift(event);
      approvalsByProject.set(project.id, list);

      if (decision === 'acknowledged') {
        project.approval_status = 'approved';
        project.approved_version = project.latest_version;
      } else {
        project.approval_status = 'clarification_requested';
      }
      project.owner_unread_events += 1;
      project.updated_at = ts;
      return {
        event,
        workspace: toClientDto(project, clone(list)),
      };
    },

    async recordClientAnswers(clientToken, { answers, clientName = '' }) {
      const project = findByClient(clientToken);
      if (!project) return null;
      const ts = new Date(now()).toISOString();
      const entry = {
        id: crypto.randomUUID(),
        clientName,
        answers: clone(answers),
        submittedAt: ts,
      };
      project.client_answers_json.unshift(entry);
      project.owner_unread_events += 1;
      project.updated_at = ts;
      return {
        entry,
        workspace: toClientDto(project, clone(approvalsByProject.get(project.id) || [])),
      };
    },

    async startPairing(token) {
      const found = findByOwnerOrDevice(token);
      if (!found) return { ok: false, code: 'NOT_FOUND' };
      if (found.role !== 'owner') return { ok: false, code: 'FORBIDDEN' };

      // Invalidate any previous open pairing sessions for this project
      for (const s of pairingsById.values()) {
        if (s.project_id === found.project.id && s.status === 'open') {
          s.status = 'expired';
        }
      }

      const code = generateSixDigitCode();
      const id = crypto.randomUUID();
      const ts = new Date(now()).toISOString();
      const expiresAt = new Date(now() + PAIR_TTL_MS).toISOString();
      pairingsById.set(id, {
        id,
        project_id: found.project.id,
        code_hash: hashSecret(code),
        status: 'open',
        requested_device_name: '',
        claim_secret_hash: null,
        created_at: ts,
        expires_at: expiresAt,
      });
      return { ok: true, pairId: id, code, expiresAt };
    },

    async requestPairing({ code, deviceName }) {
      const codeHash = hashSecret(code);
      const tNow = now();
      let session = null;
      for (const s of pairingsById.values()) {
        if (s.status === 'open' && Date.parse(s.expires_at) > tNow && sameHash(s.code_hash, codeHash)) {
          session = s;
          break;
        }
      }
      if (!session) return null;
      const claimSecret = generateToken();
      session.status = 'pending_approval';
      session.requested_device_name = deviceName;
      session.claim_secret_hash = hashSecret(claimSecret);
      return {
        pairId: session.id,
        claimSecret,
        status: session.status,
        expiresAt: session.expires_at,
      };
    },

    async decidePairing(token, pairId, { approve }) {
      const found = findByOwnerOrDevice(token);
      if (!found) return { ok: false, code: 'NOT_FOUND' };
      if (found.role !== 'owner') return { ok: false, code: 'FORBIDDEN' };

      const session = pairingsById.get(pairId);
      if (!session || session.project_id !== found.project.id) return { ok: false, code: 'NOT_FOUND' };
      if (Date.parse(session.expires_at) <= now()) {
        session.status = 'expired';
        return { ok: false, code: 'PAIR_EXPIRED' };
      }
      if (session.status !== 'pending_approval') return { ok: false, code: 'INVALID_STATE' };

      if (!approve) {
        session.status = 'denied';
        return { ok: true, status: 'denied' };
      }

      // Mark approved ONLY; deviceToken is generated at claimPairing() so plaintext never rests in storage.
      session.status = 'approved';
      return { ok: true, status: 'approved' };
    },

    async claimPairing({ pairId, claimSecret }) {
      const session = pairingsById.get(pairId);
      if (!session || !session.claim_secret_hash || !sameHash(session.claim_secret_hash, hashSecret(claimSecret))) {
        return { ok: false, code: 'NOT_FOUND' };
      }
      if (Date.parse(session.expires_at) <= now()) {
        session.status = 'expired';
        return { ok: false, code: 'PAIR_EXPIRED' };
      }
      if (session.status === 'pending_approval') return { ok: true, status: 'pending_approval' };
      if (session.status === 'denied') return { ok: true, status: 'denied' };
      if (session.status === 'approved') {
        session.status = 'claimed';
        const deviceToken = generateToken();
        const ts = new Date(now()).toISOString();
        const device = {
          id: crypto.randomUUID(),
          project_id: session.project_id,
          device_token_hash: hashSecret(deviceToken),
          device_name: session.requested_device_name || 'Paired device',
          created_at: ts,
          last_seen_at: ts,
          revoked_at: null,
        };
        const list = devicesByProject.get(session.project_id) || [];
        list.push(device);
        devicesByProject.set(session.project_id, list);
        return { ok: true, status: 'claimed', deviceToken, deviceId: device.id };
      }
      return { ok: false, code: 'ALREADY_CLAIMED' };
    },

    async revokeDevice(token, deviceId) {
      const found = findByOwnerOrDevice(token);
      if (!found) return { ok: false, code: 'NOT_FOUND' };
      if (found.role !== 'owner') return { ok: false, code: 'FORBIDDEN' };
      const list = devicesByProject.get(found.project.id) || [];
      const target = list.find((d) => d.id === deviceId && !d.revoked_at);
      if (!target) return { ok: false, code: 'NOT_FOUND' };
      target.revoked_at = new Date(now()).toISOString();
      return { ok: true };
    },

    async cleanupExpired() {
      const tNow = now();
      let count = 0;
      for (const [id, p] of projects.entries()) {
        if (Date.parse(p.expires_at) <= tNow) {
          projects.delete(id);
          approvalsByProject.delete(id);
          devicesByProject.delete(id);
          count += 1;
        }
      }
      for (const [pid, s] of pairingsById.entries()) {
        if (Date.parse(s.expires_at) <= tNow) pairingsById.delete(pid);
      }
      return count;
    },
  };
}

export function createPgCloudProjectStore(pool) {
  const resolveOwnerOrDevice = async (token) => {
    const hash = hashSecret(token);
    const ownerRes = await pool.query(
      `SELECT * FROM cloud_projects WHERE owner_token_hash = $1 AND expires_at > NOW() LIMIT 1`,
      [hash]
    );
    if (ownerRes.rows[0] && sameHash(ownerRes.rows[0].owner_token_hash, hash)) {
      return { project: ownerRes.rows[0], role: 'owner', device: null };
    }
    const devRes = await pool.query(
      `SELECT p.*, d.id AS _dev_id, d.device_token_hash AS _dev_hash
       FROM paired_devices d
       JOIN cloud_projects p ON p.id = d.project_id
       WHERE d.device_token_hash = $1 AND d.revoked_at IS NULL AND p.expires_at > NOW()
       LIMIT 1`,
      [hash]
    );
    const row = devRes.rows[0];
    if (row && sameHash(row._dev_hash, hash)) {
      await pool.query(`UPDATE paired_devices SET last_seen_at = NOW() WHERE id = $1`, [row._dev_id]);
      return { project: row, role: 'paired_device', device: { id: row._dev_id } };
    }
    return null;
  };

  const resolveClient = async (clientToken) => {
    const hash = hashSecret(clientToken);
    const res = await pool.query(
      `SELECT * FROM cloud_projects WHERE client_token_hash = $1 AND expires_at > NOW() LIMIT 1`,
      [hash]
    );
    const row = res.rows[0];
    return row && sameHash(row.client_token_hash, hash) ? row : null;
  };

  const fetchApprovals = async (projectId) => {
    const res = await pool.query(
      `SELECT id, version_number AS "versionNumber", decision, client_name AS "clientName", comment, created_at AS "createdAt"
       FROM project_approvals WHERE project_id = $1 ORDER BY created_at DESC LIMIT 50`,
      [projectId]
    );
    return res.rows;
  };

  const fetchDevices = async (projectId) => {
    const res = await pool.query(
      `SELECT id, device_name, created_at, last_seen_at, revoked_at
       FROM paired_devices WHERE project_id = $1 ORDER BY created_at DESC`,
      [projectId]
    );
    return res.rows;
  };

  const fetchPendingPairings = async (projectId) => {
    const res = await pool.query(
      `SELECT id, status, requested_device_name, created_at, expires_at
       FROM pairing_sessions
       WHERE project_id = $1 AND expires_at > NOW() AND status IN ('open', 'pending_approval')
       ORDER BY created_at DESC`,
      [projectId]
    );
    return res.rows;
  };

  const hydrateOwner = async (row, role) => {
    const [approvals, devices, pairings] = await Promise.all([
      fetchApprovals(row.id),
      fetchDevices(row.id),
      fetchPendingPairings(row.id),
    ]);
    return toOwnerDto(row, approvals, devices, pairings, role);
  };

  return {
    async health() {
      try {
        await pool.query('SELECT 1 FROM cloud_projects LIMIT 1');
        return { available: true };
      } catch (err) {
        return { available: false, reason: err?.code || 'Database unreachable' };
      }
    },

    async createProject({ title, chain, privateNotes = '', progressUpdates = [], ttlDays = 30 }) {
      const ownerToken = generateToken();
      const clientToken = generateToken();
      const expiresAt = new Date(Date.now() + ttlDays * DAY_MS).toISOString();
      const latestVersion = Array.isArray(chain?.versions) && chain.versions.length ? chain.versions[chain.versions.length - 1].number : 1;

      const res = await pool.query(
        `INSERT INTO cloud_projects
          (owner_token_hash, client_token_hash, title, latest_version, sync_seq, chain_json, private_notes, progress_updates_json, expires_at)
         VALUES ($1, $2, $3, $4, 1, $5::jsonb, $6, $7::jsonb, $8::timestamptz)
         RETURNING *`,
        [
          hashSecret(ownerToken),
          hashSecret(clientToken),
          title,
          latestVersion,
          JSON.stringify(chain),
          privateNotes,
          JSON.stringify(progressUpdates),
          expiresAt,
        ]
      );
      return {
        ownerToken,
        clientToken,
        project: toOwnerDto(res.rows[0], [], [], [], 'owner'),
      };
    },

    async getOwnerProject(token) {
      const found = await resolveOwnerOrDevice(token);
      if (!found) return null;
      return hydrateOwner(found.project, found.role);
    },

    async updateProject(token, { expectedVersion, expectedSyncSeq, title, chain, privateNotes, progressUpdates }) {
      const found = await resolveOwnerOrDevice(token);
      if (!found) return { ok: false, code: 'NOT_FOUND' };
      const { project, role } = found;

      const versionMismatch =
        expectedVersion !== undefined && expectedVersion !== null && Number(expectedVersion) !== project.latest_version;
      const syncMismatch =
        expectedSyncSeq !== undefined && expectedSyncSeq !== null && Number(expectedSyncSeq) !== project.sync_seq;

      if (versionMismatch || syncMismatch) {
        return { ok: false, code: 'VERSION_CONFLICT', latest: await hydrateOwner(project, role) };
      }

      const nextTitle = typeof title === 'string' && title.trim() ? title.trim() : project.title;
      const chainChanged = chain !== undefined && JSON.stringify(chain) !== JSON.stringify(project.chain_json);
      const nextChain = chainChanged ? chain : project.chain_json;

      let nextVersion = project.latest_version;
      let nextApprovalStatus = project.approval_status;
      if (chainChanged) {
        const chainLatest = Array.isArray(nextChain?.versions) && nextChain.versions.length
          ? nextChain.versions[nextChain.versions.length - 1].number
          : project.latest_version;
        nextVersion = Math.max(project.latest_version + 1, chainLatest);
        if (project.approval_status === 'approved' && project.approved_version !== nextVersion) {
          nextApprovalStatus = 'pending_approval';
        }
      }

      const nextSyncSeq = (project.sync_seq ?? 1) + 1;
      const nextNotes = typeof privateNotes === 'string' ? privateNotes : project.private_notes;
      const nextProgress = Array.isArray(progressUpdates) ? progressUpdates : project.progress_updates_json;

      const res = await pool.query(
        `UPDATE cloud_projects
         SET title = $2, latest_version = $3, sync_seq = $4, approval_status = $5, chain_json = $6::jsonb,
             private_notes = $7, progress_updates_json = $8::jsonb, updated_at = NOW()
         WHERE id = $1 AND latest_version = $9 AND sync_seq = $10
         RETURNING *`,
        [
          project.id,
          nextTitle,
          nextVersion,
          nextSyncSeq,
          nextApprovalStatus,
          JSON.stringify(nextChain),
          nextNotes,
          JSON.stringify(nextProgress),
          project.latest_version,
          project.sync_seq ?? 1,
        ]
      );
      if (!res.rows[0]) {
        const refreshed = await resolveOwnerOrDevice(token);
        return { ok: false, code: 'VERSION_CONFLICT', latest: refreshed ? await hydrateOwner(refreshed.project, role) : null };
      }
      return { ok: true, project: await hydrateOwner(res.rows[0], role) };
    },

    async requestApproval(token) {
      const found = await resolveOwnerOrDevice(token);
      if (!found) return null;
      const res = await pool.query(
        `UPDATE cloud_projects SET approval_status = 'pending_approval', sync_seq = sync_seq + 1, updated_at = NOW() WHERE id = $1 RETURNING *`,
        [found.project.id]
      );
      return hydrateOwner(res.rows[0], found.role);
    },

    async ackNotifications(token) {
      const found = await resolveOwnerOrDevice(token);
      if (!found) return null;
      await pool.query(`UPDATE cloud_projects SET owner_unread_events = 0 WHERE id = $1`, [found.project.id]);
      return { ok: true };
    },

    async deleteProject(token) {
      const found = await resolveOwnerOrDevice(token);
      if (!found) return { ok: false, code: 'NOT_FOUND' };
      if (found.role !== 'owner') return { ok: false, code: 'FORBIDDEN' };
      const res = await pool.query(`DELETE FROM cloud_projects WHERE id = $1 RETURNING id`, [found.project.id]);
      return res.rows.length > 0 ? { ok: true } : { ok: false, code: 'NOT_FOUND' };
    },

    async getClientWorkspace(clientToken) {
      const project = await resolveClient(clientToken);
      if (!project) return null;
      return toClientDto(project, await fetchApprovals(project.id));
    },

    async recordClientApproval(clientToken, { decision, clientName = '', comment = '' }) {
      const project = await resolveClient(clientToken);
      if (!project) return null;
      const evRes = await pool.query(
        `INSERT INTO project_approvals (project_id, version_number, decision, client_name, comment)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id, version_number AS "versionNumber", decision, client_name AS "clientName", comment, created_at AS "createdAt"`,
        [project.id, project.latest_version, decision, clientName, comment]
      );
      const nextStatus = decision === 'acknowledged' ? 'approved' : 'clarification_requested';
      const nextApprovedVersion = decision === 'acknowledged' ? project.latest_version : project.approved_version;
      const updRes = await pool.query(
        `UPDATE cloud_projects
         SET approval_status = $2, approved_version = $3, owner_unread_events = owner_unread_events + 1, updated_at = NOW()
         WHERE id = $1 RETURNING *`,
        [project.id, nextStatus, nextApprovedVersion]
      );
      return {
        event: evRes.rows[0],
        workspace: toClientDto(updRes.rows[0], await fetchApprovals(project.id)),
      };
    },

    async recordClientAnswers(clientToken, { answers, clientName = '' }) {
      const project = await resolveClient(clientToken);
      if (!project) return null;
      const entry = {
        id: crypto.randomUUID(),
        clientName,
        answers,
        submittedAt: new Date().toISOString(),
      };
      const nextList = [entry, ...(project.client_answers_json || [])].slice(0, 30);
      const updRes = await pool.query(
        `UPDATE cloud_projects
         SET client_answers_json = $2::jsonb, owner_unread_events = owner_unread_events + 1, updated_at = NOW()
         WHERE id = $1 RETURNING *`,
        [project.id, JSON.stringify(nextList)]
      );
      return {
        entry,
        workspace: toClientDto(updRes.rows[0], await fetchApprovals(project.id)),
      };
    },

    async startPairing(token) {
      const found = await resolveOwnerOrDevice(token);
      if (!found) return { ok: false, code: 'NOT_FOUND' };
      if (found.role !== 'owner') return { ok: false, code: 'FORBIDDEN' };

      // Invalidate any previous open pairing codes for this project
      await pool.query(
        `UPDATE pairing_sessions SET status = 'expired' WHERE project_id = $1 AND status = 'open'`,
        [found.project.id]
      );

      const code = generateSixDigitCode();
      const expiresAt = new Date(Date.now() + PAIR_TTL_MS).toISOString();
      const res = await pool.query(
        `INSERT INTO pairing_sessions (project_id, code_hash, status, expires_at)
         VALUES ($1, $2, 'open', $3::timestamptz)
         RETURNING id, expires_at`,
        [found.project.id, hashSecret(code), expiresAt]
      );
      return { ok: true, pairId: res.rows[0].id, code, expiresAt: res.rows[0].expires_at };
    },

    async requestPairing({ code, deviceName }) {
      const claimSecret = generateToken();
      const res = await pool.query(
        `UPDATE pairing_sessions
         SET status = 'pending_approval', requested_device_name = $2, claim_secret_hash = $3
         WHERE code_hash = $1 AND status = 'open' AND expires_at > NOW()
         RETURNING id, status, expires_at`,
        [hashSecret(code), deviceName, hashSecret(claimSecret)]
      );
      if (!res.rows[0]) return null;
      return {
        pairId: res.rows[0].id,
        claimSecret,
        status: res.rows[0].status,
        expiresAt: res.rows[0].expires_at,
      };
    },

    async decidePairing(token, pairId, { approve }) {
      const found = await resolveOwnerOrDevice(token);
      if (!found) return { ok: false, code: 'NOT_FOUND' };
      if (found.role !== 'owner') return { ok: false, code: 'FORBIDDEN' };

      const res = await pool.query(
        `SELECT * FROM pairing_sessions WHERE id = $1 AND project_id = $2 LIMIT 1`,
        [pairId, found.project.id]
      );
      const session = res.rows[0];
      if (!session) return { ok: false, code: 'NOT_FOUND' };
      if (Date.parse(session.expires_at) <= Date.now()) {
        await pool.query(`UPDATE pairing_sessions SET status = 'expired' WHERE id = $1`, [pairId]);
        return { ok: false, code: 'PAIR_EXPIRED' };
      }
      if (session.status !== 'pending_approval') return { ok: false, code: 'INVALID_STATE' };

      if (!approve) {
        await pool.query(`UPDATE pairing_sessions SET status = 'denied' WHERE id = $1`, [pairId]);
        return { ok: true, status: 'denied' };
      }

      await pool.query(`UPDATE pairing_sessions SET status = 'approved' WHERE id = $1`, [pairId]);
      return { ok: true, status: 'approved' };
    },

    async claimPairing({ pairId, claimSecret }) {
      const res = await pool.query(`SELECT * FROM pairing_sessions WHERE id = $1 LIMIT 1`, [pairId]);
      const session = res.rows[0];
      if (!session || !session.claim_secret_hash || !sameHash(session.claim_secret_hash, hashSecret(claimSecret))) {
        return { ok: false, code: 'NOT_FOUND' };
      }
      if (Date.parse(session.expires_at) <= Date.now()) {
        await pool.query(`UPDATE pairing_sessions SET status = 'expired' WHERE id = $1`, [pairId]);
        return { ok: false, code: 'PAIR_EXPIRED' };
      }
      if (session.status === 'pending_approval') return { ok: true, status: 'pending_approval' };
      if (session.status === 'denied') return { ok: true, status: 'denied' };

      if (session.status === 'approved') {
        // Atomic single-winner transition prevents concurrent duplicate claims
        const claimedRes = await pool.query(
          `UPDATE pairing_sessions
           SET status = 'claimed'
           WHERE id = $1 AND status = 'approved' AND expires_at > NOW()
           RETURNING project_id, requested_device_name`,
          [pairId]
        );
        if (!claimedRes.rows[0]) {
          return { ok: false, code: 'ALREADY_CLAIMED' };
        }
        const deviceToken = generateToken();
        const devRes = await pool.query(
          `INSERT INTO paired_devices (project_id, device_token_hash, device_name)
           VALUES ($1, $2, $3) RETURNING id`,
          [claimedRes.rows[0].project_id, hashSecret(deviceToken), claimedRes.rows[0].requested_device_name || 'Paired device']
        );
        return { ok: true, status: 'claimed', deviceToken, deviceId: devRes.rows[0].id };
      }
      return { ok: false, code: 'ALREADY_CLAIMED' };
    },

    async revokeDevice(token, deviceId) {
      const found = await resolveOwnerOrDevice(token);
      if (!found) return { ok: false, code: 'NOT_FOUND' };
      if (found.role !== 'owner') return { ok: false, code: 'FORBIDDEN' };
      const res = await pool.query(
        `UPDATE paired_devices SET revoked_at = NOW()
         WHERE id = $1 AND project_id = $2 AND revoked_at IS NULL RETURNING id`,
        [deviceId, found.project.id]
      );
      return res.rows.length > 0 ? { ok: true } : { ok: false, code: 'NOT_FOUND' };
    },

    async cleanupExpired() {
      const r1 = await pool.query(`DELETE FROM cloud_projects WHERE expires_at <= NOW()`);
      await pool.query(`DELETE FROM pairing_sessions WHERE expires_at <= NOW()`);
      return r1.rowCount || 0;
    },
  };
}
