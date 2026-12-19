import React, { useEffect, useState } from 'react';
import { useModalFocus } from './useModalFocus.js';
import {
  createCloudProject,
  decideDevicePairing,
  fetchOwnerProject,
  startDevicePairing,
} from '../api/cloudProjects.js';
import { CLOUD_OWNER_TOKEN_KEY } from '../pages/PairDevice.jsx';

const CLOUD_CLIENT_TOKEN_KEY = 'briefready.cloudClientToken.v1';

/**
 * Accessible modal opened from the top-bar "Connect Device" button.
 * Offers all three pairing methods in one place:
 *   1. Scannable QR code
 *   2. 6-digit one-time pairing code (5-minute expiry, explicit owner approval required)
 *   3. Direct pairing URL (/pair/<code>)
 * Also provides a direct link to /pair for connecting this browser as a secondary device.
 */
export function ConnectDeviceModal({
  open,
  onClose,
  cloudAvailable,
  hasAnalysedContent,
  chain,
  briefTitle,
  onCopyText,
  onCloudLinked,
}) {
  const dialogRef = useModalFocus(open, onClose);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [pairInfo, setPairInfo] = useState(null); // { code, pairUrl, qrDataUrl, expiresAt }
  const [pendingRequests, setPendingRequests] = useState([]);
  const [approvalMessage, setApprovalMessage] = useState('');

  const getStoredOwnerToken = () => {
    try {
      return window.localStorage.getItem(CLOUD_OWNER_TOKEN_KEY) || '';
    } catch {
      return '';
    }
  };

  useEffect(() => {
    if (!open) {
      setError('');
      setApprovalMessage('');
      return undefined;
    }
    if (!cloudAvailable) return undefined;

    let active = true;
    const pollPending = async () => {
      const token = getStoredOwnerToken();
      if (!token) return;
      const res = await fetchOwnerProject(token);
      if (!active || !res.ok) return;
      const pending = (res.data.project?.pendingPairings || []).filter(
        (p) => p.status === 'pending_approval'
      );
      setPendingRequests(pending);
    };

    pollPending();
    const timer = setInterval(pollPending, 2500);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [open, cloudAvailable, pairInfo]);

  if (!open) return null;

  const handleDecide = async (pairId, deviceName, approve) => {
    const token = getStoredOwnerToken();
    if (!token) return;
    setError('');
    const res = await decideDevicePairing(token, pairId, approve);
    if (!res.ok) {
      setError(res.error || 'Could not process pairing decision.');
      return;
    }
    setPendingRequests((prev) => prev.filter((p) => p.id !== pairId));
    setApprovalMessage(
      approve
        ? `Approved "${deviceName || 'Secondary Device'}"! It will finish connecting automatically.`
        : `Denied pairing request from "${deviceName || 'Secondary Device'}".`
    );
    if (approve) setPairInfo(null);
  };

  const handleGenerateCode = async () => {
    setError('');
    setBusy(true);
    try {
      let token = getStoredOwnerToken();

      // If this brief is not yet cloud-synced, enable Cloud Sync first in one step
      if (!token) {
        if (!chain) {
          setError('Paste or select a client request first before pairing another device.');
          setBusy(false);
          return;
        }
        const created = await createCloudProject({
          title: briefTitle || 'Project Brief',
          chain,
          privateNotes: '',
          progressUpdates: [],
        });
        if (!created.ok) {
          setError(created.error || 'Could not enable cloud sync.');
          setBusy(false);
          return;
        }
        token = created.data.ownerToken;
        try {
          window.localStorage.setItem(CLOUD_OWNER_TOKEN_KEY, created.data.ownerToken);
          window.localStorage.setItem(CLOUD_CLIENT_TOKEN_KEY, created.data.clientToken);
        } catch {
          // ignore storage errors
        }
        onCloudLinked?.();
      }

      const started = await startDevicePairing(token);
      if (!started.ok) {
        setError(
          started.code === 'FORBIDDEN'
            ? 'Only the primary project owner can generate pairing codes.'
            : started.error || 'Could not generate a pairing code.'
        );
        setBusy(false);
        return;
      }

      const pairUrl = `${window.location.origin}/pair/${started.data.code}`;
      let qrDataUrl = '';
      try {
        const QRCode = (await import('qrcode')).default;
        qrDataUrl = await QRCode.toDataURL(pairUrl, { width: 176, margin: 1 });
      } catch {
        qrDataUrl = '';
      }

      setPairInfo({
        code: started.data.code,
        pairUrl,
        qrDataUrl,
        expiresAt: started.data.expiresAt,
      });
    } finally {
      setBusy(false);
    }
  };

  const scrollToCloudPanel = () => {
    onClose();
    setTimeout(() => {
      const el = document.querySelector('[data-testid="cloud-sync-panel"]');
      el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 80);
  };

  return (
    <div
      ref={dialogRef}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-labelledby="connect-device-modal-title"
      data-testid="connect-device-modal"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
    >
      <div className="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-5 shadow-xl dark:border-slate-700 dark:bg-slate-900">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 id="connect-device-modal-title" className="text-base font-bold text-slate-900 dark:text-white">
              Connect Another Device
            </h3>
            <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
              Sync this project securely to a phone, tablet, or second browser using a QR code, 6-digit code, or direct link.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Connect Device dialog"
            className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-700 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            ✕
          </button>
        </div>

        {!cloudAvailable ? (
          <div className="mt-4 rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
            Device pairing requires the backend database to be online. Your local brief review continues to work offline.
          </div>
        ) : (
          <div className="mt-4 space-y-4">
            {/* Primary device: Generate QR + 6-digit code + link */}
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 dark:border-slate-800 dark:bg-slate-950/60">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="text-xs font-semibold text-slate-900 dark:text-white">
                    Share from this device
                  </h4>
                  <p className="text-[11px] text-slate-600 dark:text-slate-400">
                    Codes expire in 5 minutes and require your explicit approval before access is granted.
                  </p>
                </div>
                <button
                  type="button"
                  data-testid="modal-generate-pair-btn"
                  disabled={busy || (!hasAnalysedContent && !getStoredOwnerToken())}
                  onClick={handleGenerateCode}
                  className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-slate-600 dark:disabled:bg-slate-800 dark:disabled:text-slate-400"
                >
                  {busy ? 'Generating…' : pairInfo ? 'Regenerate Code' : 'Generate QR & 6-Digit Code'}
                </button>
              </div>

              {!hasAnalysedContent && !getStoredOwnerToken() && (
                <p className="mt-2 text-[11px] text-slate-600 dark:text-slate-400">
                  Paste or choose a sample request first to share a project from this device.
                </p>
              )}

              {pendingRequests.length > 0 && (
                <div
                  data-testid="modal-pending-approvals"
                  className="mt-3 space-y-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs dark:border-amber-700 dark:bg-amber-950/50"
                >
                  <p className="font-semibold text-amber-900 dark:text-amber-200">
                    Incoming Device Request — Approve to connect:
                  </p>
                  {pendingRequests.map((p) => (
                    <div
                      key={p.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-white px-2.5 py-2 dark:bg-slate-900"
                    >
                      <span className="font-semibold text-slate-900 dark:text-white">
                        {p.requestedDeviceName || 'Secondary Device'}
                      </span>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          data-testid="modal-approve-pair-btn"
                          onClick={() => handleDecide(p.id, p.requestedDeviceName, true)}
                          className="rounded-md bg-emerald-700 px-3 py-1 text-xs font-semibold text-white hover:bg-emerald-800"
                        >
                          Approve
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDecide(p.id, p.requestedDeviceName, false)}
                          className="rounded-md border border-rose-400 bg-white px-3 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-50 dark:border-rose-700 dark:bg-slate-900 dark:text-rose-300"
                        >
                          Deny
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {approvalMessage && (
                <div
                  role="status"
                  className="mt-3 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200"
                >
                  {approvalMessage}
                </div>
              )}

              {pairInfo && (
                <div className="mt-3 flex flex-col gap-3 rounded-lg border border-indigo-200 bg-white p-3 sm:flex-row sm:items-center dark:border-indigo-800 dark:bg-slate-900">
                  {pairInfo.qrDataUrl && (
                    <img
                      src={pairInfo.qrDataUrl}
                      alt="Scan this QR code to pair another device"
                      className="h-32 w-32 self-center rounded border border-slate-200 bg-white p-1"
                    />
                  )}
                  <div className="flex-1 space-y-2 text-xs">
                    <div>
                      <span className="block text-[11px] text-slate-600 dark:text-slate-400">
                        One-time 6-digit code:
                      </span>
                      <div className="mt-0.5 flex items-center gap-2">
                        <span
                          data-testid="modal-pair-code"
                          className="font-mono text-2xl font-bold tracking-widest text-indigo-700 dark:text-indigo-300"
                        >
                          {pairInfo.code}
                        </span>
                        <button
                          type="button"
                          onClick={() => onCopyText?.(pairInfo.code, '6-digit pairing code')}
                          className="rounded border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                        >
                          Copy Code
                        </button>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onCopyText?.(pairInfo.pairUrl, 'Pairing link')}
                        className="rounded border border-indigo-300 bg-indigo-50 px-2.5 py-1 text-[11px] font-semibold text-indigo-800 hover:bg-indigo-100 dark:border-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-200"
                      >
                        Copy Pairing Link
                      </button>
                      <button
                        type="button"
                        onClick={scrollToCloudPanel}
                        className="rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                      >
                        Manage &amp; Approve Devices
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Secondary device: Join with code */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white p-3 text-xs dark:border-slate-800 dark:bg-slate-950/40">
              <div>
                <h4 className="font-semibold text-slate-900 dark:text-white">
                  Connecting this browser to another device?
                </h4>
                <p className="text-[11px] text-slate-600 dark:text-slate-400">
                  Open the pairing page to enter a 6-digit code from your primary device.
                </p>
              </div>
              <a
                href="/pair"
                className="rounded-lg border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
              >
                Enter 6-Digit Code →
              </a>
            </div>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="mt-3 rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-900 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-200"
          >
            {error}
          </div>
        )}

        <div className="mt-4 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
