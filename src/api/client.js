/**
 * Centralized frontend API client.
 * Uses VITE_API_BASE_URL when configured; defaults to same-origin `/api` (via Vite dev proxy or reverse proxy).
 * Handles loading, timeout, offline, 4xx, and 5xx states cleanly without throwing uncaught exceptions.
 */

export function getApiBaseUrl() {
  const raw =
    typeof import.meta !== 'undefined' && import.meta.env
      ? import.meta.env.VITE_API_BASE_URL || ''
      : '';
  return String(raw).replace(/\/$/, '');
}

async function apiRequest(path, { method = 'GET', body, timeoutMs = 8000, fetchImpl = fetch } = {}) {
  const url = `${getApiBaseUrl()}${path}`;
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;

  try {
    const response = await fetchImpl(url, {
      method,
      headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: controller?.signal,
    });

    const data = await response.json().catch(() => null);

    if (!response.ok) {
      const serverMsg = data?.error;
      const code = data?.code || `HTTP_${response.status}`;
      const fallbackMsg =
        response.status >= 500
          ? 'Server error occurred. Local browser mode remains active.'
          : `Request failed (HTTP ${response.status}).`;

      return {
        ok: false,
        status: response.status,
        code,
        error: serverMsg || fallbackMsg,
        data,
      };
    }

    return {
      ok: true,
      status: response.status,
      code: null,
      error: null,
      data,
    };
  } catch (err) {
    const isTimeout = err?.name === 'AbortError';
    return {
      ok: false,
      status: 0,
      code: isTimeout ? 'TIMEOUT' : 'OFFLINE',
      error: isTimeout
        ? 'Backend request timed out. Local browser mode remains active.'
        : 'Backend unreachable (running in offline local mode).',
      data: null,
    };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function fetchHealth(options) {
  const res = await apiRequest('/api/health', { timeoutMs: 6000, ...options });
  if (!res.ok || !res.data) {
    return {
      // ok/code/status let isWakingError() tell "still booting" from "no API here".
      ok: false,
      code: res.ok ? 'NOT_AN_API' : res.code,
      status: res.status,
      online: false,
      version: null,
      database: { available: false, reason: res.error },
      questionnaires: { available: false, reason: res.error },
      ai: { configured: false, available: false, provider: null },
      error: res.error,
    };
  }
  return {
    ok: true,
    online: true,
    version: res.data.version || '1.0.0',
    database: res.data.database || { available: false },
    questionnaires: res.data.questionnaires || { available: false, reason: 'Not reported by this server' },
    ai: {
      configured: Boolean(res.data.ai?.configured),
      available: Boolean(res.data.ai?.available),
      provider: res.data.ai?.provider || null,
      reason: res.data.ai?.reason || null,
      // Each provider listed on the server: [{ name, configured, available }] (names only, no keys).
      providers: Array.isArray(res.data.ai?.providers)
        ? res.data.ai.providers
            .filter((p) => p && typeof p.name === 'string')
            .map((p) => ({ name: p.name.slice(0, 20), configured: Boolean(p.configured), available: Boolean(p.available) }))
        : [],
    },
    error: null,
  };
}

export async function extractWithAi(text, options) {
  const res = await apiRequest('/api/extract', {
    method: 'POST',
    body: { text },
    // The server tries each AI provider in turn within about 19 s (AI_TOTAL_TIMEOUT_MS).
    timeoutMs: 25000,
    ...options,
  });

  if (!res.ok) {
    return {
      ok: false,
      proposals: [],
      rejectedCount: 0,
      provider: null,
      error: res.error,
      code: res.code,
      kind: res.data?.kind || null,
      status: res.status,
    };
  }

  if (!Array.isArray(res.data?.proposals)) {
    // A 200 that is not our JSON (e.g. a proxy's HTML page): an unreadable answer, not "nothing found".
    return {
      ok: false,
      proposals: [],
      rejectedCount: 0,
      provider: null,
      error: 'The AI answer could not be read.',
      code: 'AI_MALFORMED_JSON',
      kind: 'bad-json',
      status: res.status,
    };
  }

  return {
    ok: true,
    proposals: res.data.proposals,
    rejectedCount: Number(res.data?.rejectedCount || 0),
    provider: res.data?.provider || 'server',
    error: null,
    code: null,
  };
}

export async function saveBrief(payload, options) {
  const res = await apiRequest('/api/briefs', {
    method: 'POST',
    body: payload,
    timeoutMs: 8000,
    ...options,
  });

  if (!res.ok) {
    return {
      ok: false,
      error: res.error,
      code: res.code,
      data: null,
    };
  }

  return {
    ok: true,
    error: null,
    code: null,
    data: res.data,
  };
}

export async function loadBrief(token, options) {
  const res = await apiRequest(`/api/briefs/${encodeURIComponent(token)}`, {
    method: 'GET',
    timeoutMs: 8000,
    ...options,
  });

  if (!res.ok) {
    return {
      ok: false,
      error: res.error,
      code: res.code,
      data: null,
    };
  }

  return {
    ok: true,
    error: null,
    code: null,
    data: res.data,
  };
}

export async function deleteBrief(token, options) {
  const res = await apiRequest(`/api/briefs/${encodeURIComponent(token)}`, {
    method: 'DELETE',
    timeoutMs: 8000,
    ...options,
  });

  if (!res.ok) {
    return {
      ok: false,
      error: res.error,
      code: res.code,
    };
  }

  return {
    ok: true,
    error: null,
    code: null,
  };
}

// ----- Client questionnaires (Stage 3). Results are { ok, status, code, error, data }. -----
const enc = (t) => encodeURIComponent(String(t));

export const createQuestionnaire = (payload, options) =>
  apiRequest('/api/questionnaires', { method: 'POST', body: payload, timeoutMs: 10000, ...options });

export const getClientQuestionnaire = (token, options) =>
  apiRequest(`/api/q/${enc(token)}`, { timeoutMs: 10000, ...options });

export const submitQuestionnaireAnswers = (token, payload, options) =>
  apiRequest(`/api/q/${enc(token)}/answers`, { method: 'POST', body: payload, timeoutMs: 20000, ...options });

export const getOwnerQuestionnaire = (token, options) =>
  apiRequest(`/api/owner/${enc(token)}`, { timeoutMs: 10000, ...options });

export const reopenQuestionnaire = (token, options) =>
  apiRequest(`/api/owner/${enc(token)}/reopen`, { method: 'POST', body: {}, timeoutMs: 10000, ...options });

export const revokeQuestionnaire = (token, options) =>
  apiRequest(`/api/owner/${enc(token)}/revoke`, { method: 'POST', body: {}, timeoutMs: 10000, ...options });

export const deleteQuestionnaire = (token, options) =>
  apiRequest(`/api/owner/${enc(token)}`, { method: 'DELETE', timeoutMs: 10000, ...options });
