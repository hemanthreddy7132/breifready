import React from 'react';

export function Header({
  darkMode,
  onToggleDarkMode,
  validatorStats,
  aiEnabled,
  onRequestToggleAi,
}) {
  const allVerified =
    validatorStats.failedQuotes === 0 && validatorStats.totalAttemptedQuotes > 0;
  const hasFailures = validatorStats.failedQuotes > 0;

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
            <div className="flex items-center gap-2">
              <h1 className="text-lg font-bold tracking-tight text-slate-900 dark:text-white">
                BriefReady
              </h1>
              <span className="hidden rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-600 sm:inline-block dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300">
                Local-first • Nothing stored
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
            <span>{validatorStats.label}</span>
          </div>

          {/* Optional AI Toggle */}
          <button
            type="button"
            onClick={onRequestToggleAi}
            aria-pressed={aiEnabled}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
              aiEnabled
                ? 'border-indigo-500 bg-indigo-50 text-indigo-800 hover:bg-indigo-100 dark:border-indigo-500 dark:bg-indigo-950/60 dark:text-indigo-200'
                : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800'
            }`}
          >
            <span
              className={`h-2 w-2 rounded-full ${aiEnabled ? 'bg-indigo-500' : 'bg-slate-400'}`}
              aria-hidden="true"
            />
            <span>AI Assist: {aiEnabled ? 'ON' : 'OFF'}</span>
          </button>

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
