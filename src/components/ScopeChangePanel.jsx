import React, { useMemo, useState } from 'react';
import { analyzeScopeChanges, formatScopeReportAsText } from '../engine/scopeAnalysis.js';

const KIND_STYLE = {
  added: 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-200',
  modified: 'bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-200',
  removed: 'bg-rose-100 text-rose-900 dark:bg-rose-950/60 dark:text-rose-200',
};

/**
 * Scope Change Analysis panel (Feature 1).
 * Compares Version 1 (baseline) against the current version and/or any newly pasted
 * client message, highlights potential scope creep with exact evidence quotes,
 * and lets the freelancer review and acknowledge each change.
 */
export function ScopeChangePanel({
  hasAnalysedContent,
  baselineVersion,
  currentVersion,
  openQuestions = [],
  acknowledgedIds = [],
  onToggleAcknowledge,
  onAcknowledgeAll,
  onCopyReport,
}) {
  const [newMessage, setNewMessage] = useState('');
  const ackSet = useMemo(() => new Set(acknowledgedIds || []), [acknowledgedIds]);

  const analysis = useMemo(() => {
    if (!hasAnalysedContent || !baselineVersion) return null;
    return analyzeScopeChanges({
      baselineVersion,
      currentVersion,
      newClientText: newMessage,
      openQuestions,
    });
  }, [hasAnalysedContent, baselineVersion, currentVersion, newMessage, openQuestions]);

  if (!hasAnalysedContent) return null;

  const unacknowledged = (analysis?.changes || []).filter((c) => !ackSet.has(c.id));

  return (
    <section
      aria-labelledby="scope-change-heading"
      data-testid="scope-change-panel"
      className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 id="scope-change-heading" className="text-base font-semibold text-slate-900 dark:text-white">
              Scope Change Analysis
            </h2>
            {analysis?.hasScopeCreep && (
              <span
                data-testid="scope-creep-badge"
                className="rounded-full bg-rose-100 px-2.5 py-0.5 text-xs font-semibold text-rose-900 dark:bg-rose-950/70 dark:text-rose-200"
              >
                {analysis.counts.scopeCreep} potential scope creep
              </span>
            )}
          </div>
          <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
            Compares Version 1 against the latest version and any new client message below. Exact quotes only — no cost or timeline estimates are invented.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {unacknowledged.length > 0 && (
            <button
              type="button"
              data-testid="acknowledge-all-scope-btn"
              onClick={() => onAcknowledgeAll?.(analysis.changes.map((c) => c.id))}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              Acknowledge all ({unacknowledged.length})
            </button>
          )}
          {analysis && analysis.counts.total > 0 && (
            <button
              type="button"
              data-testid="copy-scope-report-btn"
              onClick={() => onCopyReport?.(formatScopeReportAsText(analysis, ackSet))}
              className="rounded-lg bg-blue-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
            >
              Copy Scope Report
            </button>
          )}
        </div>
      </div>

      {/* Optional ad-hoc new client message comparison */}
      <div className="mt-3">
        <label htmlFor="scope-check-input" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
          Compare a new client message or change request against the current brief (optional)
        </label>
        <div className="mt-1 flex gap-2">
          <textarea
            id="scope-check-input"
            data-testid="scope-check-input"
            rows={2}
            value={newMessage}
            onChange={(e) => setNewMessage(e.target.value)}
            placeholder="Paste a follow-up email or chat message (e.g. 'Can we also add a mobile app and move the deadline to May 1?')"
            className="flex-1 rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-900 focus:border-blue-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          />
          {newMessage && (
            <button
              type="button"
              onClick={() => setNewMessage('')}
              className="self-start rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
            >
              Clear
            </button>
          )}
        </div>
      </div>

      {/* Summary counters */}
      {analysis && analysis.counts.total > 0 ? (
        <>
          <div className="mt-3 flex flex-wrap gap-2 text-xs" data-testid="scope-change-counts">
            <span className="rounded-md bg-slate-100 px-2 py-0.5 font-medium text-slate-800 dark:bg-slate-800 dark:text-slate-200">
              {analysis.counts.total} total
            </span>
            <span className="rounded-md bg-emerald-50 px-2 py-0.5 font-medium text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200">
              +{analysis.counts.added} added
            </span>
            <span className="rounded-md bg-amber-50 px-2 py-0.5 font-medium text-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
              ~{analysis.counts.modified} modified
            </span>
            <span className="rounded-md bg-rose-50 px-2 py-0.5 font-medium text-rose-800 dark:bg-rose-950/40 dark:text-rose-200">
              -{analysis.counts.removed} removed
            </span>
          </div>

          <ul className="mt-3 space-y-2.5">
            {analysis.changes.map((ch) => {
              const isAck = ackSet.has(ch.id);
              return (
                <li
                  key={ch.id}
                  data-testid="scope-change-item"
                  className={`rounded-lg border p-3 text-xs ${
                    isAck
                      ? 'border-slate-200 bg-slate-50/70 opacity-80 dark:border-slate-800 dark:bg-slate-950/40'
                      : ch.scopeCreep
                        ? 'border-rose-300 bg-rose-50/30 dark:border-rose-900 dark:bg-rose-950/20'
                        : 'border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-950/60'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className={`rounded px-1.5 py-0.5 text-[11px] font-semibold uppercase ${KIND_STYLE[ch.kind]}`}>
                        {ch.kind}
                      </span>
                      {ch.scopeCreep && (
                        <span className="rounded bg-rose-600 px-1.5 py-0.5 text-[11px] font-semibold text-white">
                          Scope creep
                        </span>
                      )}
                      <span className="font-semibold text-slate-900 dark:text-white">{ch.title}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => onToggleAcknowledge?.(ch.id)}
                      className={`rounded-md border px-2 py-1 text-[11px] font-medium ${
                        isAck
                          ? 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200'
                          : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200'
                      }`}
                    >
                      {isAck ? '✓ Acknowledged' : 'Acknowledge'}
                    </button>
                  </div>

                  <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <div className="rounded border border-slate-200 bg-slate-50 px-2.5 py-1.5 dark:border-slate-800 dark:bg-slate-900">
                      <span className="block text-[10px] font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400">
                        Before (baseline)
                      </span>
                      <span className="text-slate-800 dark:text-slate-200">
                        {ch.beforeQuote ? `“${ch.beforeQuote}”` : 'Not stated in baseline'}
                      </span>
                    </div>
                    <div className="rounded border border-slate-200 bg-slate-50 px-2.5 py-1.5 dark:border-slate-800 dark:bg-slate-900">
                      <span className="block text-[10px] font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-400">
                        After ({ch.source === 'new-request' ? 'new message' : 'current version'})
                      </span>
                      <span className="text-slate-800 dark:text-slate-200">
                        {ch.afterQuote ? `“${ch.afterQuote}”` : 'Removed / reopened'}
                      </span>
                    </div>
                  </div>

                  {ch.impactNote && (
                    <p className="mt-1.5 text-[11px] text-slate-600 dark:text-slate-400">{ch.impactNote}</p>
                  )}
                </li>
              );
            })}
          </ul>
        </>
      ) : (
        <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
          No scope changes detected yet. Apply a client reply in Step 7 or paste a new client message above to compare against Version 1.
        </p>
      )}
    </section>
  );
}
