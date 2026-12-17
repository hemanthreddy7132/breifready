import React from 'react';

const STATUS_BADGE = {
  open: {
    label: 'Unresolved conflict',
    cls: 'bg-rose-100 text-rose-900 dark:bg-rose-950/70 dark:text-rose-200',
  },
  flagged: {
    label: 'Flagged for client',
    cls: 'bg-amber-100 text-amber-900 dark:bg-amber-950/70 dark:text-amber-200',
  },
  keep_a: {
    label: 'Resolved (Statement A)',
    cls: 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950/70 dark:text-emerald-200',
  },
  keep_b: {
    label: 'Resolved (Statement B)',
    cls: 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950/70 dark:text-emerald-200',
  },
};

/**
 * Conflict Detection Panel (Feature 2).
 * Displays contradictory client statements with both verbatim quotes and an explanation.
 * Never automatically assumes which statement is correct; lets the user pick A, pick B,
 * or flag for client clarification.
 */
export function ConflictDetectorPanel({
  conflicts = [],
  resolutions = {},
  onResolveConflict,
  onCopyConflictQuestion,
}) {
  if (!conflicts || conflicts.length === 0) return null;

  const openCount = conflicts.filter((c) => !resolutions[c.id] || resolutions[c.id] === 'open').length;

  return (
    <section
      aria-labelledby="conflict-detector-heading"
      data-testid="conflict-detector-panel"
      className="rounded-xl border border-rose-200 bg-white p-5 shadow-sm dark:border-rose-900/70 dark:bg-slate-900"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 id="conflict-detector-heading" className="text-base font-semibold text-slate-900 dark:text-white">
              Conflict Detection
            </h2>
            <span
              data-testid="conflict-count-badge"
              className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                openCount > 0
                  ? 'bg-rose-100 text-rose-900 dark:bg-rose-950/70 dark:text-rose-200'
                  : 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950/70 dark:text-emerald-200'
              }`}
            >
              {openCount > 0 ? `${openCount} unresolved` : `All ${conflicts.length} reviewed`}
            </span>
          </div>
          <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
            Contradictory statements found in the client&apos;s wording. BriefReady never guesses which one is right — choose a resolution or flag it for the client.
          </p>
        </div>
      </div>

      <ul className="mt-3 space-y-3">
        {conflicts.map((conflict) => {
          const state = resolutions[conflict.id] || 'open';
          const badge = STATUS_BADGE[state] || STATUS_BADGE.open;

          return (
            <li
              key={conflict.id}
              data-testid="conflict-item"
              className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5 text-xs dark:border-slate-800 dark:bg-slate-950/60"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-slate-900 dark:text-white">{conflict.title}</span>
                <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${badge.cls}`}>
                  {badge.label}
                </span>
              </div>

              <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                <div
                  className={`rounded-lg border p-2.5 ${
                    state === 'keep_a'
                      ? 'border-emerald-400 bg-emerald-50/60 dark:border-emerald-700 dark:bg-emerald-950/30'
                      : 'border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900'
                  }`}
                >
                  <span className="block text-[10px] font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400">
                    Statement A ({conflict.statementA.source})
                  </span>
                  <q className="mt-0.5 block font-medium text-slate-900 dark:text-slate-100">
                    {conflict.statementA.quote}
                  </q>
                </div>

                <div
                  className={`rounded-lg border p-2.5 ${
                    state === 'keep_b'
                      ? 'border-emerald-400 bg-emerald-50/60 dark:border-emerald-700 dark:bg-emerald-950/30'
                      : 'border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900'
                  }`}
                >
                  <span className="block text-[10px] font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400">
                    Statement B ({conflict.statementB.source})
                  </span>
                  <q className="mt-0.5 block font-medium text-slate-900 dark:text-slate-100">
                    {conflict.statementB.quote}
                  </q>
                </div>
              </div>

              <p className="mt-2 text-slate-700 dark:text-slate-300">{conflict.explanation}</p>

              <div className="mt-2.5 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => onResolveConflict?.(conflict.id, state === 'keep_a' ? 'open' : 'keep_a', conflict)}
                  className={`rounded-md border px-2.5 py-1 text-[11px] font-medium ${
                    state === 'keep_a'
                      ? 'border-emerald-600 bg-emerald-600 text-white'
                      : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200'
                  }`}
                >
                  Use Statement A
                </button>
                <button
                  type="button"
                  onClick={() => onResolveConflict?.(conflict.id, state === 'keep_b' ? 'open' : 'keep_b', conflict)}
                  className={`rounded-md border px-2.5 py-1 text-[11px] font-medium ${
                    state === 'keep_b'
                      ? 'border-emerald-600 bg-emerald-600 text-white'
                      : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200'
                  }`}
                >
                  Use Statement B
                </button>
                <button
                  type="button"
                  onClick={() => onResolveConflict?.(conflict.id, state === 'flagged' ? 'open' : 'flagged', conflict)}
                  className={`rounded-md border px-2.5 py-1 text-[11px] font-medium ${
                    state === 'flagged'
                      ? 'border-amber-600 bg-amber-600 text-white'
                      : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200'
                  }`}
                >
                  {state === 'flagged' ? 'Flagged for client' : 'Flag for client'}
                </button>
                <button
                  type="button"
                  onClick={() => onCopyConflictQuestion?.(conflict.clarifyingQuestion)}
                  className="ml-auto rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                >
                  Copy clarifying question
                </button>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
