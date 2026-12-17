/**
 * Frontend API client for Cloud Version History, Client Approvals,
 * Client Live Workspace, and Secure Device Pairing.
 */
const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '');

async function apiJson(path, { method = 'GET', body, timeoutMs = 15000 } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${API_BASE_URL}${path}`, {
      method,
      headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        code: data.code || 'API_ERROR',
        error: data.error || `Request failed (${res.status})`,
        latest: data.latest || null,
      };
    }
    return { ok: true, status: res.status, data };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      code: err?.name === 'AbortError' ? 'TIMEOUT' : 'NETWORK_ERROR',
      error: err?.name === 'AbortError' ? 'Request timed out.' : 'Could not reach the server.',
    };
  } finally {
    clearTimeout(timer);
  }
}

export const createCloudProject = (payload) => apiJson('/api/projects', { method: 'POST', body: payload });
export const fetchOwnerProject = (token) => apiJson(`/api/projects/owner/${encodeURIComponent(token)}`);
export const updateOwnerProject = (token, payload) =>
  apiJson(`/api/projects/owner/${encodeURIComponent(token)}`, { method: 'PUT', body: payload });
export const requestClientApproval = (token) =>
  apiJson(`/api/projects/owner/${encodeURIComponent(token)}/request-approval`, { method: 'POST' });
export const ackOwnerNotifications = (token) =>
  apiJson(`/api/projects/owner/${encodeURIComponent(token)}/ack-notifications`, { method: 'POST' });
export const deleteCloudProject = (token) =>
  apiJson(`/api/projects/owner/${encodeURIComponent(token)}`, { method: 'DELETE' });

// Client Live Workspace
export const fetchClientWorkspace = (clientToken) =>
  apiJson(`/api/workspace/${encodeURIComponent(clientToken)}`);
export const submitClientApproval = (clientToken, payload) =>
  apiJson(`/api/workspace/${encodeURIComponent(clientToken)}/approval`, { method: 'POST', body: payload });
export const submitClientWorkspaceAnswers = (clientToken, payload) =>
  apiJson(`/api/workspace/${encodeURIComponent(clientToken)}/answers`, { method: 'POST', body: payload });

// Secure Device Pairing
export const startDevicePairing = (token) =>
  apiJson(`/api/projects/owner/${encodeURIComponent(token)}/pair/start`, { method: 'POST' });
export const requestDevicePairing = (payload) => apiJson('/api/pair/request', { method: 'POST', body: payload });
export const decideDevicePairing = (token, pairId, approve) =>
  apiJson(`/api/projects/owner/${encodeURIComponent(token)}/pair/${encodeURIComponent(pairId)}/decision`, {
    method: 'POST',
    body: { approve },
  });
export const claimDevicePairing = (payload) => apiJson('/api/pair/claim', { method: 'POST', body: payload });
export const revokePairedDevice = (token, deviceId) =>
  apiJson(`/api/projects/owner/${encodeURIComponent(token)}/devices/${encodeURIComponent(deviceId)}/revoke`, {
    method: 'POST',
  });
