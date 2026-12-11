import React from 'react';
import { buildHighlightSegments } from '../engine/sanitize.js';

export function HighlightedSource({ rawText, items, activeItemId, onSelectItem }) {
  const segments = buildHighlightSegments(rawText, items);

  return (
    <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-4 dark:border-slate-800 dark:bg-slate-950/50">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
          Highlighted original
        </h3>
        {rawText.trim() && (
          <div className="flex items-center gap-3 text-xs">
            <span className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
              <span
                className="h-3 w-3 rounded bg-emerald-200 ring-1 ring-emerald-400 dark:bg-emerald-900/70 dark:ring-emerald-600"
                aria-hidden="true"
              />
              Confirmed
            </span>
            <span className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
              <span
                className="h-3 w-3 rounded bg-amber-200 ring-1 ring-amber-400 dark:bg-amber-900/70 dark:ring-amber-600"
                aria-hidden="true"
              />
              Unclear / Vague
            </span>
          </div>
        )}
      </div>

      {!rawText.trim() ? (
        <div className="mt-3 rounded-lg border border-dashed border-slate-300 bg-white p-5 text-center text-xs text-slate-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400">
          Paste a request above to see the original wording with quoted phrases highlighted.
        </div>
      ) : (
        <div
          className="mt-3 max-h-64 overflow-y-auto whitespace-pre-wrap break-words rounded-lg border border-slate-200 bg-white p-3.5 text-sm leading-relaxed text-slate-800 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200"
          aria-label="Original request with highlighted quotes"
        >
          {segments.map((seg, idx) => {
            if (!seg.highlighted) {
              return <React.Fragment key={idx}>{seg.text}</React.Fragment>;
            }

            const isActive = activeItemId && seg.itemId === activeItemId;
            const colorClass =
              seg.label === 'Confirmed'
                ? 'bg-emerald-200/85 text-emerald-950 ring-emerald-500 dark:bg-emerald-900/70 dark:text-emerald-100'
                : 'bg-amber-200/85 text-amber-950 ring-amber-500 dark:bg-amber-900/70 dark:text-amber-100';

            return (
              <mark
                key={idx}
                onClick={() => onSelectItem?.(seg.itemId)}
                title={`${seg.label}: ${seg.title}`}
                className={`cursor-pointer rounded px-1 py-0.5 font-medium transition ${colorClass} ${
                  isActive ? 'ring-2 ring-offset-1' : 'hover:ring-1'
                }`}
              >
                {seg.text}
              </mark>
            );
          })}
        </div>
      )}
    </div>
  );
}
