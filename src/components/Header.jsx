import React from 'react';

export function Header({
  darkMode,
  onToggleDarkMode,
  validatorStats,
  hasAnalysedContent,
  aiEnabled,
  onRequestToggleAi,
  backendHealth,
  healthChecking,
  serverWaking = false,
  onOpenConnectDevice,
}) {
  const allVerified =
    validatorStats.failedQuotes === 0 && validatorStats.totalAttemptedQuotes > 0;
  const hasFailures = validatorStats.failedQuotes > 0;

  const aiAvailable = Boolean(backendHealth?.online && backendHealth?.ai?.available);
  const dbAvailable = Boolean(backendHealth?.online && backendHealth?.database?.available);

  let backendLabel = 'Backend: Offline (Local mode)';
  if (healthChecking) {
    backendLabel = 'Backend: Checking...';
  } else if (serverWaking) {
    backendLabel = 'Backend: Offline — waking up…';
  } else if (backendHealth?.online) {
    const parts = [];
    if (dbAvailable) parts.push('DB');
    if (aiAvailable) parts.push('AI');
    backendLabel =
      parts.length > 0 ? `Backend: Online (${parts.join(' + ')})` : 'Backend: Online (Core only)';
  }

  const aiUnavailableReason = !backendHealth?.online
    ? 'AI Assist unavailable (backend offline)'
    : backendHealth?.ai?.reason === 'AI_DAILY_CAP_REACHED'
      ? 'AI limit reached, rule-based review still works.'
      : backendHealth?.ai?.configured
        ? `AI Assist unavailable (live provider check failed${backendHealth?.ai?.reason ? `: ${backendHealth.ai.reason}` : ''})`
        : 'AI Assist unavailable (no server API key configured)';

  return (
    <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur dark:border-slate-800 dark:bg-slate-950/95">
      <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
        <div className="flex items-center gap-3">
          <div
            className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-600 text-white shadow-sm"
            aria-hidden="true"
          >
            <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
              <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
            </svg>
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-lg font-bold tracking-tight text-slate-900 dark:text-white">
                BriefReady
              </h1>
              <span
                data-testid="backend-status-pill"
                className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium ${
                  healthChecking
                    ? 'border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                    : backendHealth?.online
                      ? 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200'
                      : 'border-slate-200 bg-slate-100 text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                }`}
                title={
                  backendHealth?.online
                    ? `API v${backendHealth.version} online`
                    : 'Running 100% locally in your browser'
                }
              >
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    healthChecking
                      ? 'bg-slate-400'
                      : backendHealth?.online
                        ? 'bg-emerald-500'
                        : 'bg-slate-400'
                  }`}
                  aria-hidden="true"
                />
                {backendLabel}
              </span>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Separates confirmed client facts from unclear or missing requirements
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Quote Grounding Validator Badge */}
          <div
            data-testid="validator-badge"
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold ${
              hasFailures
                ? 'border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-700 dark:bg-amber-950/60 dark:text-amber-200'
                : allVerified
                  ? 'border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-200'
                  : 'border-slate-200 bg-slate-100 text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
            }`}
            title="Every Confirmed and Unclear item must match an exact substring in the pasted text"
            aria-live="polite"
          >
            <span
              className={`h-2 w-2 rounded-full ${
                hasFailures
                  ? 'bg-amber-500'
                  : allVerified
                    ? 'bg-emerald-500'
                    : 'bg-slate-400'
              }`}
              aria-hidden="true"
            />
            <span>{hasAnalysedContent ? validatorStats.label : 'Waiting for request'}</span>
          </div>

          {/* Optional AI Toggle (disabled with explanation unless /api/health reports AI available) */}
          <button
            type="button"
            data-testid="ai-assist-toggle"
            onClick={onRequestToggleAi}
            disabled={!aiAvailable && !aiEnabled}
            aria-pressed={aiEnabled}
            title={aiAvailable ? 'Toggle optional server-side AI extraction' : aiUnavailableReason}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition disabled:cursor-not-allowed disabled:opacity-55 ${
              aiEnabled
                ? 'border-indigo-500 bg-indigo-50 text-indigo-800 hover:bg-indigo-100 dark:border-indigo-500 dark:bg-indigo-950/60 dark:text-indigo-200'
                : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800'
            }`}
          >
            <span
              className={`h-2 w-2 rounded-full ${
                aiEnabled ? 'bg-indigo-500' : aiAvailable ? 'bg-emerald-500' : 'bg-slate-400'
              }`}
              aria-hidden="true"
            />
            <span>
              {aiAvailable
                ? `AI Assist: ${aiEnabled ? 'ON' : 'OFF'}`
                : 'AI Assist (Unavailable)'}
            </span>
          </button>

          {/* Top-bar Device Pairing Actions: Connect Device (QR/Code/Link) + Join with Code (/pair) */}
          <button
            type="button"
            data-testid="header-connect-device-btn"
            onClick={onOpenConnectDevice}
            title="Pair another device using QR code, 6-digit code, or direct link"
            className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-300 bg-indigo-50 px-2.5 py-1.5 text-xs font-semibold text-indigo-800 hover:bg-indigo-100 dark:border-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-200 dark:hover:bg-indigo-900/60"
          >
            <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <rect x="2" y="3" width="14" height="10" rx="2" />
              <path d="M8 17h2M18 8h2a2 2 0 012 2v9a2 2 0 01-2 2h-4a2 2 0 01-2-2v-3" />
            </svg>
            <span>Connect Device</span>
          </button>

          <a
            href="/pair"
            data-testid="header-join-device-btn"
            title="Enter a 6-digit code to connect this device to an existing project"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M10 13a5 5 0 007.54.54l3-3a5 5 0 00-7.07-7.07l-1.72 1.71" />
              <path strokeLinecap="round" strokeLinejoin="round" d="M14 11a5 5 0 00-7.54-.54l-3 3a5 5 0 007.07 7.07l1.71-1.71" />
            </svg>
            <span>Join with Code</span>
          </a>

          {/* Light / Dark Mode Toggle */}
          <button
            type="button"
            onClick={onToggleDarkMode}
            aria-pressed={darkMode}
            aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            {darkMode ? (
              <>
                <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                  <circle cx="12" cy="12" r="4" />
                  <path d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32l1.41 1.41M2 12h2m16 0h2M4.93 19.07l1.41-1.41m11.32-11.32l1.41-1.41" />
                </svg>
                <span className="hidden sm:inline">Light</span>
              </>
            ) : (
              <>
                <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                  <path d="M21 12.79A9 9 0 1111.21 3 7 7 0 0021 12.79z" />
                </svg>
                <span className="hidden sm:inline">Dark</span>
              </>
            )}
          </button>
        </div>
      </div>
    </header>
  );
}
