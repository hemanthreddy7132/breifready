import React, { useEffect, useRef, useState } from 'react';
import { claimDevicePairing, requestDevicePairing } from '../api/cloudProjects.js';

export const CLOUD_OWNER_TOKEN_KEY = 'briefready.cloudOwnerToken.v1';

/**
 * Secure Device Pairing page (/pair or /pair/:code) — Feature 7.
 * Secondary device enters the 6-digit code (or arrives via QR code URL),
 * requests pairing, waits for explicit owner approval, and stores the revocable
 * deviceToken in localStorage before redirecting to the main workspace.
 */
export default function PairDevice({ initialCode = '' }) {
  const [code, setCode] = useState(String(initialCode || '').replace(/\D/g, '').slice(0, 6));
  const [deviceName, setDeviceName] = useState(() => {
    const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
    if (/Mobile|Android|iPhone/i.test(ua)) return 'Mobile Browser';
    return 'Secondary Browser';
  });
  const [session, setSession] = useState(null);
  const [statusText, setStatusText] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const pollRef = useRef(null);

  useEffect(() => () => {
    if (pollRef.current) clearInterval(pollRef.current);
  }, []);

  const handleRequest = async (e) => {
    e.preventDefault();
    setError('');
    setStatusText('');
    if (!/^\d{6}$/.test(code.trim())) {
      setError('Enter the 6-digit pairing code shown on your primary device.');
      return;
    }
    setBusy(true);
    const res = await requestDevicePairing({
      code: code.trim(),
      deviceName: deviceName.trim() || 'Secondary Device',
    });
    setBusy(false);
    if (!res.ok) {
      setError(res.error || 'Pairing code is invalid or expired.');
      return;
    }
    const { pairId, claimSecret } = res.data;
    setSession({ pairId, claimSecret });
    setStatusText('Waiting for explicit approval on your primary device…');

    pollRef.current = setInterval(async () => {
      const claim = await claimDevicePairing({ pairId, claimSecret });
      if (!claim.ok) {
        clearInterval(pollRef.current);
        setError(claim.error || 'Pairing expired.');
        setSession(null);
        return;
      }
      if (claim.data.status === 'denied') {
        clearInterval(pollRef.current);
        setError('The owner denied this pairing request.');
        setSession(null);
        return;
      }
      if (claim.data.status === 'claimed' && claim.data.deviceToken) {
        clearInterval(pollRef.current);
        try {
          window.localStorage.setItem(CLOUD_OWNER_TOKEN_KEY, claim.data.deviceToken);
        } catch {
          // ignore storage errors
        }
        setStatusText('Device approved! Opening synced project…');
        window.location.href = '/';
      }
    }, 2000);
  };

  return (
    <div className="min-h-screen bg-slate-100 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <main className="mx-auto flex min-h-screen max-w-md items-center px-4 py-12">
        <div className="w-full rounded-xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <p className="text-xs font-semibold uppercase tracking-wide text-blue-600 dark:text-blue-400">
          BriefReady · Secure Device Pairing
        </p>
        <h1 className="mt-1 text-lg font-bold text-slate-900 dark:text-white">Pair this device</h1>
        <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
          Enter the short-lived 6-digit code from your primary device. Access is granted only after the owner clicks Approve.
        </p>

        <form onSubmit={handleRequest} className="mt-4 space-y-3">
          <div>
            <label htmlFor="pair-code-input" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              6-digit pairing code
            </label>
            <input
              id="pair-code-input"
              data-testid="pair-code-input"
              type="text"
              inputMode="numeric"
              maxLength={6}
              value={code}
              disabled={Boolean(session)}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder="123456"
              className="mt-1 w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 font-mono text-lg tracking-widest text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>

          <div>
            <label htmlFor="pair-device-name" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Device name (shown to owner)
            </label>
            <input
              id="pair-device-name"
              data-testid="pair-device-name"
              type="text"
              maxLength={80}
              value={deviceName}
              disabled={Boolean(session)}
              onChange={(e) => setDeviceName(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>

          <button
            type="submit"
            data-testid="request-pair-btn"
            disabled={busy || Boolean(session)}
            className="w-full rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
          >
            {session ? 'Waiting for owner approval…' : busy ? 'Sending request…' : 'Request Pairing'}
          </button>
        </form>

        {statusText && (
          <p role="status" data-testid="pair-status" className="mt-3 rounded-lg bg-blue-50 p-3 text-xs text-blue-800 dark:bg-blue-950/40 dark:text-blue-200">
            {statusText}
          </p>
        )}

        {error && (
          <p role="alert" data-testid="pair-error" className="mt-3 rounded-lg bg-rose-50 p-3 text-xs text-rose-800 dark:bg-rose-950/40 dark:text-rose-200">
            {error}
          </p>
        )}
      </div>
    </main>
    </div>
  );
}
