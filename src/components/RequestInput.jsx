import React from 'react';
import { SAMPLE_REQUESTS } from '../data/sampleRequests.js';
import { MAX_RECOMMENDED_CHARS } from '../engine/sanitize.js';

export function RequestInput({
  value,
  onChange,
  onClear,
  onSelectSample,
  aiAvailable,
  aiConfigured,
  aiReason,
  aiEnabled,
  aiLoading,
  aiError,
  aiStats,
  onRunAi,
  backendOnline,
}) {
  const charCount = value.length;
  const isOverLimit = charCount > MAX_RECOMMENDED_CHARS;

  return (
    <section
      aria-labelledby="request-input-heading"
      className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2
            id="request-input-heading"
            className="text-base font-semibold text-slate-900 dark:text-white"
          >
            1. Paste the request
          </h2>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            Paste one client email or chat message below, or try a sample in one click.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {aiAvailable && aiEnabled && value.trim() && (
            <button
              type="button"
              onClick={onRunAi}
              disabled={aiLoading}
              className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {aiLoading ? 'Running AI Assist...' : 'Run AI Assist'}
            </button>
          )}
          <button
            type="button"
            onClick={onClear}
            disabled={!value}
            className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            Clear
          </button>
        </div>
      </div>

      {/* Prominent one-click sample loader */}
      <div
        id="sample-requests"
        tabIndex={-1}
        className="mt-3 rounded-lg border border-blue-200/80 bg-blue-50/60 p-3 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:border-blue-900/70 dark:bg-blue-950/25"
        role="group"
        aria-label="Sample client requests"
      >
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold text-blue-900 dark:text-blue-200">
            Try a sample in one click:
          </span>
          {SAMPLE_REQUESTS.map((sample) => (
            <button
              key={sample.id}
              type="button"
              onClick={() => onSelectSample(sample.text)}
              className="rounded-md border border-blue-300 bg-white px-3 py-1.5 text-xs font-semibold text-blue-900 shadow-2xs transition hover:border-blue-500 hover:bg-blue-600 hover:text-white dark:border-blue-800 dark:bg-slate-900 dark:text-blue-100 dark:hover:border-blue-500 dark:hover:bg-blue-600"
            >
              {sample.name}
            </button>
          ))}
        </div>
      </div>

      <label htmlFor="client-request-textarea" className="sr-only">
        Client project request text
      </label>
      <textarea
        id="client-request-textarea"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        rows={5}
        placeholder="Example: Hi! We need a modern, clean website built quickly with a few pages and a contact form, etc. Need this ASAP."
        className="mt-3 w-full resize-y rounded-lg border border-slate-300 bg-slate-50 p-3 text-sm leading-relaxed text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-blue-400"
      />

      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs">
        <span
          className={
            isOverLimit
              ? 'font-medium text-amber-700 dark:text-amber-300'
              : 'text-slate-500 dark:text-slate-400'
          }
        >
          {charCount.toLocaleString()} characters
          {isOverLimit &&
            ` (above recommended ${MAX_RECOMMENDED_CHARS.toLocaleString()} chars — still processed locally)`}
        </span>

        {!aiAvailable && (
          <span className="text-slate-500 dark:text-slate-400" data-testid="ai-unavailable-note">
            {!backendOnline
              ? 'AI Assist disabled (backend offline — local rule extraction active).'
              : aiReason === 'AI_DAILY_CAP_REACHED'
                ? 'AI limit reached, rule-based review still works.'
                : aiConfigured
                  ? 'AI Assist disabled (live AI provider check failed — local rule extraction active).'
                  : 'AI Assist disabled (no server API key configured).'}
          </span>
        )}

        {aiStats && (
          <span className="text-indigo-700 dark:text-indigo-300">
            AI proposed {aiStats.proposed} extra item(s): {aiStats.addedVerified} verified,{' '}
            {aiStats.rejected} rejected by validator
          </span>
        )}
      </div>

      {aiError && (
        <div
          role="status"
          className="mt-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-700 dark:bg-amber-950/60 dark:text-amber-200"
        >
          {aiError}
        </div>
      )}
    </section>
  );
}
