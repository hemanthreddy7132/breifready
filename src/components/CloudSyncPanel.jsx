import React, { useEffect, useState } from 'react';
import {
  ackOwnerNotifications,
  createCloudProject,
  decideDevicePairing,
  deleteCloudProject,
  fetchOwnerProject,
  requestClientApproval,
  revokePairedDevice,
  startDevicePairing,
  updateOwnerProject,
} from '../api/cloudProjects.js';
import { CLOUD_OWNER_TOKEN_KEY } from '../pages/PairDevice.jsx';

const CLOUD_CLIENT_TOKEN_KEY = 'briefready.cloudClientToken.v1';

const APPROVAL_LABEL = {
  draft: 'Draft (not sent for approval)',
  pending_approval: 'Pending client approval',
  approved: 'Approved by client',
  clarification_requested: 'Clarification requested by client',
};

/**
 * Unified Owner Panel for:
 *  - Feature 5: Cloud Version History (sync, cross-device reload, optimistic concurrency handling)
 *  - Feature 4: Client Approval Workflow (request approval, status, history, notifications)
 *  - Feature 6: Client Live Workspace (private link, owner-only private notes, client-visible progress updates, import client answers)
 *  - Feature 7: Secure Device Pairing (QR + 6-digit 5-min code, explicit approve/deny, device revocation)
 */
export function CloudSyncPanel({
  hasAnalysedContent,
  cloudAvailable,
  chain,
  briefTitle,
  onPullCloudChain,
  onImportClientAnswers,
  onApprovalChange,
  onNotify,
}) {
  const [ownerToken, setOwnerToken] = useState(() => {
    try {
      return window.localStorage.getItem(CLOUD_OWNER_TOKEN_KEY) || '';
    } catch {
      return '';
    }
  });
  const [clientToken, setClientToken] = useState(() => {
    try {
      return window.localStorage.getItem(CLOUD_CLIENT_TOKEN_KEY) || '';
    } catch {
      return '';
    }
  });

  const [project, setProject] = useState(null);
  const [privateNotes, setPrivateNotes] = useState('');
  const [newProgressText, setNewProgressText] = useState('');
  const [newProgressStatus, setNewProgressStatus] = useState('in_progress');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [conflictLatest, setConflictLatest] = useState(null);
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);

  // Device pairing state
  const [activePair, setActivePair] = useState(null); // { pairId, code, expiresAt, qrDataUrl }

  const persistTokens = (oTok, cTok) => {
    setOwnerToken(oTok || '');
    setClientToken(cTok || '');
    try {
      if (oTok) window.localStorage.setItem(CLOUD_OWNER_TOKEN_KEY, oTok);
      else window.localStorage.removeItem(CLOUD_OWNER_TOKEN_KEY);
      if (cTok) window.localStorage.setItem(CLOUD_CLIENT_TOKEN_KEY, cTok);
      else window.localStorage.removeItem(CLOUD_CLIENT_TOKEN_KEY);
    } catch {
      // ignore storage errors
    }
  };

  const computeUnsynced = (proj, localChain) => {
    if (!proj || !localChain) return false;
    try {
      return JSON.stringify(localChain) !== JSON.stringify(proj.chain);
    } catch {
      return false;
    }
  };

  const applyProject = (p) => {
    setProject(p);
    setPrivateNotes(p?.privateNotes || '');
    onApprovalChange?.(
      p
        ? {
            status: p.approvalStatus,
            approvedVersion: p.approvedVersion,
            updatedAt: p.updatedAt,
            clientName: p.approvals?.[0]?.clientName || '',
            unsyncedChanges: computeUnsynced(p, chain),
          }
        : null
    );
  };

  // Keep PDF approval status in sync with whether local edits diverge from the synced cloud chain
  useEffect(() => {
    if (!project) return;
    onApprovalChange?.({
      status: project.approvalStatus,
      approvedVersion: project.approvedVersion,
      updatedAt: project.updatedAt,
      clientName: project.approvals?.[0]?.clientName || '',
      unsyncedChanges: computeUnsynced(project, chain),
    });
  }, [project, chain]);

  const refreshFromCloud = async (tok = ownerToken, { pullChain = false } = {}) => {
    if (!tok || !cloudAvailable) return;
    setBusy(true);
    setError('');
    const res = await fetchOwnerProject(tok);
    setBusy(false);
    if (!res.ok) {
      if (res.status === 404) {
        setError('Cloud project was deleted, expired, or this device was revoked.');
        persistTokens('', '');
        applyProject(null);
      } else {
        setError(res.error || 'Could not reach cloud project.');
      }
      return;
    }
    applyProject(res.data.project);
    if (pullChain && res.data.project?.chain) {
      onPullCloudChain?.(res.data.project.chain);
    }
  };

  // Auto-load when a paired device or returning owner already has a token stored
  useEffect(() => {
    if (ownerToken && cloudAvailable && !project) {
      refreshFromCloud(ownerToken, { pullChain: !hasAnalysedContent });
    }
  }, [ownerToken, cloudAvailable]);

  const handleEnableCloudSync = async () => {
    if (!chain || !cloudAvailable) return;
    setBusy(true);
    setError('');
    const res = await createCloudProject({
      title: briefTitle || 'Project Brief',
      chain,
      privateNotes,
      progressUpdates: [],
    });
    setBusy(false);
    if (!res.ok) {
      setError(res.error || 'Could not enable cloud sync.');
      return;
    }
    persistTokens(res.data.ownerToken, res.data.clientToken);
    applyProject(res.data.project);
    onNotify?.('Cloud version history & Client Live Workspace created.');
  };

  const handlePushUpdate = async ({ extraProgress, metadataOnly = false } = {}) => {
    if (!ownerToken || !project || (!chain && !metadataOnly)) return;
    setBusy(true);
    setError('');
    setConflictLatest(null);
    const nextProgress = extraProgress
      ? [extraProgress, ...(project.progressUpdates || [])]
      : project.progressUpdates || [];

    const res = await updateOwnerProject(ownerToken, {
      expectedVersion: project.latestVersion,
      expectedSyncSeq: project.syncSeq,
      title: briefTitle || project.title,
      ...(metadataOnly ? {} : { chain }),
      privateNotes,
      progressUpdates: nextProgress,
    });
    setBusy(false);
    if (!res.ok) {
      if (res.code === 'VERSION_CONFLICT' && res.latest) {
        setConflictLatest(res.latest);
        setError('Another device saved a newer version. Load the latest cloud version before syncing again.');
      } else {
        setError(res.error || 'Could not sync changes.');
      }
      return;
    }
    applyProject(res.data.project);
    onNotify?.(
      metadataOnly
        ? 'Updated project notes / progress without altering brief approval.'
        : `Synced Version ${res.data.project.latestVersion} to cloud.`
    );
  };

  const handleAddProgressUpdate = async (e) => {
    e.preventDefault();
    if (!newProgressText.trim()) return;
    const upd = {
      id: `upd-${Date.now()}`,
      status: newProgressStatus,
      text: newProgressText.trim(),
      createdAt: new Date().toISOString(),
    };
    setNewProgressText('');
    await handlePushUpdate({ extraProgress: upd, metadataOnly: true });
  };

  const handleDisconnectLocal = () => {
    persistTokens('', '');
    applyProject(null);
    setActivePair(null);
    setConfirmDisconnect(false);
    setError('');
    onNotify?.('Disconnected this browser from cloud sync. Your cloud project and other devices remain intact.');
  };

  const handleRequestApproval = async () => {
    if (!ownerToken) return;
    setBusy(true);
    const res = await requestClientApproval(ownerToken);
    setBusy(false);
    if (!res.ok) {
      setError(res.error || 'Could not request approval.');
      return;
    }
    applyProject(res.data.project);
    onNotify?.('Brief marked as pending client approval. Share the Client Live Workspace link.');
  };

  const handleAckNotifications = async () => {
    if (!ownerToken) return;
    await ackOwnerNotifications(ownerToken);
    if (project) applyProject({ ...project, ownerUnreadEvents: 0 });
  };

  const handleStartPairing = async () => {
    if (!ownerToken) return;
    setBusy(true);
    setError('');
    const res = await startDevicePairing(ownerToken);
    setBusy(false);
    if (!res.ok) {
      setError(res.error || 'Could not generate pairing code.');
      return;
    }
    const pairUrl = `${window.location.origin}/pair/${res.data.code}`;
    let qrDataUrl = '';
    try {
      const QRCode = (await import('qrcode')).default;
      qrDataUrl = await QRCode.toDataURL(pairUrl, { width: 160, margin: 1 });
    } catch {
      qrDataUrl = '';
    }
    setActivePair({ ...res.data, pairUrl, qrDataUrl });
  };

  const handlePairDecision = async (pairId, approve) => {
    if (!ownerToken) return;
    const res = await decideDevicePairing(ownerToken, pairId, approve);
    if (!res.ok) {
      setError(res.error || 'Could not process pairing decision.');
      return;
    }
    onNotify?.(approve ? 'Device approved and paired.' : 'Pairing request denied.');
    await refreshFromCloud(ownerToken);
  };

  const handleRevokeDevice = async (deviceId) => {
    if (!ownerToken) return;
    const res = await revokePairedDevice(ownerToken, deviceId);
    if (!res.ok) {
      setError(res.error || 'Could not revoke device.');
      return;
    }
    onNotify?.('Device access revoked immediately.');
    await refreshFromCloud(ownerToken);
  };

  const handleDeleteCloud = async () => {
    if (!ownerToken) return;
    const res = await deleteCloudProject(ownerToken);
    if (res.ok) {
      persistTokens('', '');
      applyProject(null);
      setActivePair(null);
      onNotify?.('Cloud project and client workspace deleted.');
    }
  };

  const handleImportLatestAnswers = (entry) => {
    const lines = (entry.answers || []).map((a) => `${a.question ? `${a.question}\n` : ''}${a.answer}`).join('\n\n');
    onImportClientAnswers?.(lines);
    onNotify?.('Client workspace answers loaded into Step 7 for verification.');
  };

  const clientWorkspaceUrl = clientToken ? `${window.location.origin}/workspace/${clientToken}` : '';

  if (!hasAnalysedContent && !ownerToken) return null;

  return (
    <section
      aria-labelledby="cloud-sync-heading"
      data-testid="cloud-sync-panel"
      className="rounded-xl border border-indigo-200 bg-white p-5 shadow-sm dark:border-indigo-900/70 dark:bg-slate-900"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 id="cloud-sync-heading" className="text-base font-semibold text-slate-900 dark:text-white">
              Cloud Sync, Client Workspace &amp; Device Pairing
            </h2>
            {project && (
              <span className="rounded-full bg-indigo-100 px-2.5 py-0.5 text-xs font-semibold text-indigo-900 dark:bg-indigo-950/70 dark:text-indigo-200">
                Cloud v{project.latestVersion}
              </span>
            )}
            {project?.ownerUnreadEvents > 0 && (
              <button
                type="button"
                data-testid="unread-client-events-btn"
                onClick={handleAckNotifications}
                className="rounded-full bg-rose-600 px-2.5 py-0.5 text-xs font-semibold text-white hover:bg-rose-700"
              >
                {project.ownerUnreadEvents} new client update{project.ownerUnreadEvents === 1 ? '' : 's'} (dismiss)
              </button>
            )}
          </div>
          <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
            Optional server sync for cross-device version history, client approval sign-off, live client workspace, and QR device pairing. Core brief tools work locally without this.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {!project ? (
            <button
              type="button"
              data-testid="enable-cloud-sync-btn"
              disabled={!cloudAvailable || !chain || busy}
              onClick={handleEnableCloudSync}
              className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500 dark:disabled:bg-slate-800"
            >
              {busy ? 'Creating…' : 'Enable Cloud Sync & Client Workspace'}
            </button>
          ) : (
            <>
              <button
                type="button"
                data-testid="cloud-push-btn"
                disabled={busy || !chain}
                onClick={() => handlePushUpdate()}
                className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                {busy ? 'Syncing…' : 'Sync Latest Version'}
              </button>
              <button
                type="button"
                data-testid="cloud-refresh-btn"
                disabled={busy}
                onClick={() => refreshFromCloud(ownerToken, { pullChain: true })}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                Pull Latest
              </button>
              {!confirmDisconnect ? (
                <button
                  type="button"
                  data-testid="cloud-disconnect-btn"
                  onClick={() => setConfirmDisconnect(true)}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  Disconnect this device
                </button>
              ) : (
                <div className="flex items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-2 py-1 text-xs dark:border-amber-800 dark:bg-amber-950/40">
                  <span className="text-amber-900 dark:text-amber-200">Disconnect browser only?</span>
                  <button
                    type="button"
                    data-testid="cloud-disconnect-confirm-btn"
                    onClick={handleDisconnectLocal}
                    className="rounded bg-amber-700 px-2 py-0.5 text-[11px] font-semibold text-white hover:bg-amber-800"
                  >
                    Confirm
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDisconnect(false)}
                    className="rounded border border-slate-300 bg-white px-2 py-0.5 text-[11px] text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                  >
                    Cancel
                  </button>
                </div>
              )}
              {project.accessRole !== 'paired_device' && (
                <button
                  type="button"
                  data-testid="cloud-delete-btn"
                  onClick={handleDeleteCloud}
                  className="rounded-lg border border-rose-300 bg-white px-3 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50 dark:border-rose-800 dark:bg-slate-900 dark:text-rose-300"
                >
                  Delete Cloud Project
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {!cloudAvailable && (
        <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
          Cloud sync is currently offline (database unavailable). All local editing, conflict detection, scope analysis, and PDF export still work offline.
        </p>
      )}

      {error && (
        <div role="alert" className="mt-3 rounded-lg border border-rose-300 bg-rose-50 p-3 text-xs text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200">
          <p>{error}</p>
          {conflictLatest && (
            <button
              type="button"
              onClick={() => {
                applyProject(conflictLatest);
                onPullCloudChain?.(conflictLatest.chain);
                setConflictLatest(null);
                setError('');
              }}
              className="mt-2 rounded bg-rose-700 px-2.5 py-1 text-xs font-semibold text-white hover:bg-rose-800"
            >
              Load Latest Cloud Version (v{conflictLatest.latestVersion})
            </button>
          )}
        </div>
      )}

      {project && (
        <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
          {/* Left: Client Live Workspace + Approval Workflow */}
          <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 text-xs dark:border-slate-800 dark:bg-slate-950/50">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-semibold text-slate-900 dark:text-white">Client Live Workspace &amp; Approval</h3>
              <span
                data-testid="owner-approval-status"
                className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-900 dark:bg-amber-950/60 dark:text-amber-200"
              >
                {APPROVAL_LABEL[project.approvalStatus] || project.approvalStatus}
              </span>
            </div>

            {clientWorkspaceUrl && (
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  readOnly
                  value={clientWorkspaceUrl}
                  aria-label="Client Live Workspace link"
                  data-testid="client-workspace-url"
                  className="flex-1 rounded border border-slate-300 bg-white px-2 py-1 font-mono text-[11px] text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(clientWorkspaceUrl);
                    onNotify?.('Client Live Workspace link copied.');
                  }}
                  className="rounded bg-blue-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-blue-700"
                >
                  Copy Link
                </button>
                <a
                  href={clientWorkspaceUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                >
                  Open
                </a>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                data-testid="request-approval-btn"
                disabled={busy}
                onClick={handleRequestApproval}
                className="rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
              >
                Request Approval for v{project.latestVersion}
              </button>
            </div>

            {/* Client Approval History */}
            {project.approvals?.length > 0 && (
              <div className="border-t border-slate-200 pt-2 dark:border-slate-800">
                <span className="font-semibold text-slate-700 dark:text-slate-300">Approval History</span>
                <ul className="mt-1 space-y-1">
                  {project.approvals.slice(0, 5).map((ev) => (
                    <li key={ev.id} className="text-[11px] text-slate-700 dark:text-slate-300">
                      • <strong>{ev.decision === 'acknowledged' ? 'Approved' : 'Clarification requested'}</strong> (v{ev.versionNumber})
                      {ev.clientName ? ` by ${ev.clientName}` : ''}
                      {ev.comment ? `: “${ev.comment}”` : ''}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* Client Workspace Submitted Answers */}
            {project.clientAnswers?.length > 0 && (
              <div className="border-t border-slate-200 pt-2 dark:border-slate-800">
                <span className="font-semibold text-slate-700 dark:text-slate-300">
                  Client Workspace Answers ({project.clientAnswers.length})
                </span>
                <ul className="mt-1 space-y-1.5">
                  {project.clientAnswers.slice(0, 3).map((entry) => (
                    <li key={entry.id} className="flex items-center justify-between gap-2 rounded bg-white px-2 py-1.5 dark:bg-slate-900">
                      <span className="truncate text-[11px]">
                        {entry.answers?.length || 0} answer(s) {entry.clientName ? `from ${entry.clientName}` : ''}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleImportLatestAnswers(entry)}
                        className="rounded bg-indigo-600 px-2 py-0.5 text-[11px] font-semibold text-white hover:bg-indigo-700"
                      >
                        Import into Step 7
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* Owner-provided client-visible progress updates */}
            <form onSubmit={handleAddProgressUpdate} className="border-t border-slate-200 pt-2 dark:border-slate-800">
              <label htmlFor="progress-update-input" className="block font-semibold text-slate-700 dark:text-slate-300">
                Post Progress Update (visible in Client Workspace)
              </label>
              <div className="mt-1 flex gap-1.5">
                <select
                  aria-label="Progress status"
                  value={newProgressStatus}
                  onChange={(e) => setNewProgressStatus(e.target.value)}
                  className="rounded border border-slate-300 bg-white px-2 py-1 text-[11px] dark:border-slate-700 dark:bg-slate-900"
                >
                  <option value="in_progress">In progress</option>
                  <option value="on_track">On track</option>
                  <option value="needs_client">Needs client</option>
                  <option value="completed">Completed</option>
                </select>
                <input
                  id="progress-update-input"
                  type="text"
                  value={newProgressText}
                  onChange={(e) => setNewProgressText(e.target.value)}
                  placeholder="e.g. Wireframes ready for review"
                  className="flex-1 rounded border border-slate-300 bg-white px-2 py-1 text-[11px] dark:border-slate-700 dark:bg-slate-900"
                />
                <button
                  type="submit"
                  disabled={busy || !newProgressText.trim()}
                  className="rounded bg-slate-800 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-slate-900 disabled:opacity-40 dark:bg-slate-700"
                >
                  Post
                </button>
              </div>
            </form>
          </div>

          {/* Right: Private Freelancer Notes + Secure Device Pairing */}
          <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 text-xs dark:border-slate-800 dark:bg-slate-950/50">
            <div>
              <label htmlFor="private-owner-notes" className="block font-semibold text-slate-900 dark:text-white">
                Private Freelancer Notes (owner-only — never shown to clients)
              </label>
              <textarea
                id="private-owner-notes"
                data-testid="private-owner-notes"
                rows={2}
                value={privateNotes}
                onChange={(e) => setPrivateNotes(e.target.value)}
                placeholder="Internal risk notes, pricing thoughts, or follow-up reminders…"
                className="mt-1 w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              />
            </div>

            <div className="border-t border-slate-200 pt-2.5 dark:border-slate-800">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-semibold text-slate-900 dark:text-white">Secure Device Pairing</h3>
                {project.accessRole !== 'paired_device' ? (
                  <button
                    type="button"
                    data-testid="generate-pair-code-btn"
                    disabled={busy}
                    onClick={handleStartPairing}
                    className="rounded-lg border border-indigo-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-50 dark:border-indigo-700 dark:bg-slate-900 dark:text-indigo-300"
                  >
                    Generate QR &amp; 6-Digit Code
                  </button>
                ) : (
                  <span className="rounded bg-slate-200 px-2 py-0.5 text-[10px] font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                    Paired device (owner manages pairing)
                  </span>
                )}
              </div>

              {activePair && (
                <div data-testid="active-pair-box" className="mt-2 flex flex-wrap items-center gap-3 rounded-lg border border-indigo-200 bg-white p-2.5 dark:border-indigo-800 dark:bg-slate-900">
                  {activePair.qrDataUrl && (
                    <img src={activePair.qrDataUrl} alt="Device pairing QR code" className="h-24 w-24 rounded border border-slate-200" />
                  )}
                  <div className="space-y-1">
                    <p className="text-[11px] text-slate-600 dark:text-slate-400">One-time code (expires in 5 min):</p>
                    <p data-testid="generated-pair-code" className="font-mono text-xl font-bold tracking-widest text-indigo-700 dark:text-indigo-300">
                      {activePair.code}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      Open <span className="font-mono">/pair</span> on the other device, then approve below.
                    </p>
                  </div>
                </div>
              )}

              {/* Pending Device Approval Requests */}
              {project.pendingPairings?.filter((p) => p.status === 'pending_approval').length > 0 && (
                <div className="mt-2 space-y-1.5">
                  <span className="font-semibold text-amber-800 dark:text-amber-300">Pending Approval</span>
                  {project.pendingPairings
                    .filter((p) => p.status === 'pending_approval')
                    .map((p) => (
                      <div key={p.id} className="flex items-center justify-between gap-2 rounded border border-amber-300 bg-amber-50 px-2.5 py-1.5 dark:border-amber-800 dark:bg-amber-950/40">
                        <span className="font-medium">{p.requestedDeviceName || 'Secondary Device'}</span>
                        <div className="flex gap-1.5">
                          <button
                            type="button"
                            onClick={() => handlePairDecision(p.id, true)}
                            className="rounded bg-emerald-700 px-2 py-0.5 text-[11px] font-semibold text-white"
                          >
                            Approve
                          </button>
                          <button
                            type="button"
                            onClick={() => handlePairDecision(p.id, false)}
                            className="rounded border border-rose-400 px-2 py-0.5 text-[11px] font-semibold text-rose-700"
                          >
                            Deny
                          </button>
                        </div>
                      </div>
                    ))}
                </div>
              )}

              {/* Paired Devices List with Revocation */}
              {project.pairedDevices?.length > 0 && (
                <div className="mt-2 space-y-1">
                  <span className="font-semibold text-slate-700 dark:text-slate-300">Paired Devices</span>
                  {project.pairedDevices.map((d) => (
                    <div key={d.id} className="flex items-center justify-between gap-2 rounded bg-white px-2.5 py-1.5 dark:bg-slate-900">
                      <span>
                        <strong>{d.deviceName}</strong>{' '}
                        <span className="text-[10px] text-slate-500">
                          {d.revokedAt ? '(Revoked)' : `(Active · last seen ${String(d.lastSeenAt || '').slice(0, 10)})`}
                        </span>
                      </span>
                      {!d.revokedAt && (
                        <button
                          type="button"
                          onClick={() => handleRevokeDevice(d.id)}
                          className="rounded border border-rose-300 px-2 py-0.5 text-[11px] font-medium text-rose-700 hover:bg-rose-50 dark:border-rose-800 dark:text-rose-300"
                        >
                          Revoke
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
