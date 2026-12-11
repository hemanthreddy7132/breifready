import React, { useEffect, useRef, useState } from 'react';
import { HighlightedSource } from './HighlightedSource.jsx';

const LABEL_BADGES = {
  Confirmed:
    'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-200',
  Unclear:
    'border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-700 dark:bg-amber-950/60 dark:text-amber-200',
  Missing:
    'border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-200',
};

const PRIORITY_BADGES = {
  blocking: 'bg-rose-600 text-white',
  high: 'bg-amber-600 text-white',
  medium: 'bg-slate-600 text-white',
  low: 'bg-slate-400 text-slate-950',
};

export function ExtractionReview({
  rawText,
  items,
  decisions,
  validatorStats,
  activeItemId,
  onSelectItem,
  isEmpty,
}) {
  const [filter, setFilter] = useState('All');
  const cardRefs = useRef(new Map());

  const counts = {
    All: items.length,
    Confirmed: items.filter((i) => i.label === 'Confirmed').length,
    Unclear: items.filter((i) => i.label === 'Unclear').length,
    Missing: items.filter((i) => i.label === 'Missing').length,
  };

  const filteredItems =
    filter === 'All' ? items : items.filter((it) => it.label === filter);

  useEffect(() => {
    if (!activeItemId) return;
    const existsInItems = items.some((it) => it.id === activeItemId);
    if (!existsInItems) return;

    const inCurrentFilter = filteredItems.some((it) => it.id === activeItemId);
    if (!inCurrentFilter && filter !== 'All') {
      setFilter('All');
      return;
    }

    const el = cardRefs.current.get(activeItemId);
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [activeItemId, filter, items, filteredItems]);

  const confirmedDecisionsCount = decisions.filter((d) => d.status === 'Confirmed').length;

  return (
    <section
      aria-labelledby="review-section-heading"
      className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900"
    >
      <div>
        <h2
          id="review-section-heading"
          className="text-base font-semibold text-slate-900 dark:text-white"
        >
          2. Review
        </h2>
        <p className="text-xs text-slate-600 dark:text-slate-400">
          Inspect quote verification, highlighted original wording, the 12-decision check, and extracted findings.
        </p>
      </div>

      {/* 2a. Quote validator */}
      <div
        aria-labelledby="validator-heading"
        className="rounded-lg border border-slate-200 bg-slate-50/60 p-4 dark:border-slate-800 dark:bg-slate-950/50"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 id="validator-heading" className="text-sm font-semibold text-slate-900 dark:text-white">
              Quote validator
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Every Confirmed and Unclear finding must quote an exact substring from the pasted text.
            </p>
          </div>
          {!isEmpty && (
            <div className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm font-bold text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white">
              {validatorStats.label}
            </div>
          )}
        </div>

        {isEmpty ? (
          <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
            Paste a request above to verify quotes against the original wording.
          </p>
        ) : (
          validatorStats.failedQuotes > 0 && (
            <div className="mt-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-700 dark:bg-amber-950/60 dark:text-amber-200">
              {validatorStats.failedQuotes} item(s) failed exact quote verification and were automatically moved to Missing.
            </div>
          )
        )}
      </div>

      {/* 2b. Highlighted original */}
      <HighlightedSource
        rawText={rawText}
        items={items}
        activeItemId={activeItemId}
        onSelectItem={onSelectItem}
      />

      {/* 2c. 12-decision check */}
      <div
        aria-labelledby="decision-list-heading"
        className="rounded-lg border border-slate-200 bg-slate-50/60 p-4 dark:border-slate-800 dark:bg-slate-950/50"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 id="decision-list-heading" className="text-sm font-semibold text-slate-900 dark:text-white">
              12-decision check
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Every essential project decision is strictly marked Confirmed or Missing.
            </p>
          </div>
          {!isEmpty && (
            <span className="rounded-full bg-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-800 dark:bg-slate-800 dark:text-slate-200">
              {confirmedDecisionsCount} / {decisions.length} confirmed
            </span>
          )}
        </div>

        {isEmpty ? (
          <div className="mt-3 rounded-lg border border-dashed border-slate-300 bg-white p-5 text-center text-xs text-slate-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400">
            Paste a request above to see the 12-decision check.
          </div>
        ) : (
          <ul className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
            {decisions.map((dec) => {
              const isConfirmed = dec.status === 'Confirmed';
              return (
                <li
                  key={dec.key}
                  className={`rounded-lg border p-2.5 text-xs ${
                    isConfirmed
                      ? 'border-emerald-200 bg-emerald-50/70 dark:border-emerald-800/70 dark:bg-emerald-950/30'
                      : 'border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-900 dark:text-slate-100">
                      {dec.title}
                    </span>
                    <span
                      className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
                        isConfirmed ? LABEL_BADGES.Confirmed : LABEL_BADGES.Missing
                      }`}
                    >
                      {dec.status}
                    </span>
                  </div>
                  {isConfirmed && dec.quote ? (
                    <p
                      className="mt-1 truncate text-emerald-900 dark:text-emerald-200"
                      title={dec.quote}
                    >
                      Quote: “{dec.quote}”
                    </p>
                  ) : (
                    <p className="mt-1 text-slate-600 dark:text-slate-400">{dec.note}</p>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* 2d. Extracted findings */}
      <div
        aria-labelledby="extracted-points-heading"
        className="rounded-lg border border-slate-200 bg-slate-50/60 p-4 dark:border-slate-800 dark:bg-slate-950/50"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 id="extracted-points-heading" className="text-sm font-semibold text-slate-900 dark:text-white">
            Extracted findings
          </h3>
          {!isEmpty && (
            <div className="flex flex-wrap gap-1" role="tablist" aria-label="Filter findings">
              {['All', 'Confirmed', 'Unclear', 'Missing'].map((tab) => (
                <button
                  key={tab}
                  type="button"
                  role="tab"
                  aria-selected={filter === tab}
                  onClick={() => setFilter(tab)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
                    filter === tab
                      ? 'bg-blue-600 text-white'
                      : 'bg-white text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                  }`}
                >
                  {tab} ({counts[tab]})
                </button>
              ))}
            </div>
          )}
        </div>

        {isEmpty ? (
          <div className="mt-3 rounded-lg border border-dashed border-slate-300 bg-white p-5 text-center text-xs text-slate-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400">
            Paste a request above to see the review.
          </div>
        ) : filteredItems.length === 0 ? (
          <div className="mt-3 rounded-lg border border-dashed border-slate-300 bg-white p-5 text-center text-xs text-slate-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400">
            No {filter.toLowerCase()} items found.
          </div>
        ) : (
          <ul className="mt-3 max-h-[28rem] space-y-2.5 overflow-y-auto pr-1">
            {filteredItems.map((item) => {
              const isSelected = activeItemId === item.id;
              return (
                <li
                  key={item.id}
                  ref={(node) => {
                    if (node) cardRefs.current.set(item.id, node);
                    else cardRefs.current.delete(item.id);
                  }}
                  onClick={() => onSelectItem?.(item.id)}
                  className={`rounded-lg border p-3 text-xs transition ${
                    isSelected
                      ? 'border-blue-500 bg-blue-50/40 dark:border-blue-400 dark:bg-blue-950/30'
                      : 'border-slate-200 bg-white hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-slate-700'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
                          LABEL_BADGES[item.label] || LABEL_BADGES.Missing
                        }`}
                      >
                        {item.label}
                      </span>
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                          PRIORITY_BADGES[item.priority] || PRIORITY_BADGES.medium
                        }`}
                      >
                        {item.priority}
                      </span>
                      {item.source === 'ai' && (
                        <span className="rounded bg-indigo-100 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-800 dark:bg-indigo-950 dark:text-indigo-200">
                          AI Proposed
                        </span>
                      )}
                      {item.verified === true && (
                        <span className="text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                          ✓ Verified quote
                        </span>
                      )}
                      {item.verified === false && (
                        <span className="text-[11px] font-medium text-rose-700 dark:text-rose-300">
                          ✗ Unverified quote
                        </span>
                      )}
                    </div>
                  </div>

                  <p className="mt-1.5 text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {item.title}
                  </p>

                  {item.quote && (
                    <blockquote className="mt-1.5 border-l-2 border-slate-400 pl-2.5 italic text-slate-700 dark:border-slate-600 dark:text-slate-300">
                      “{item.quote}”
                    </blockquote>
                  )}

                  {item.note && (
                    <p className="mt-1.5 text-slate-600 dark:text-slate-400">{item.note}</p>
                  )}

                  {item.question && (
                    <p className="mt-1.5 font-medium text-slate-800 dark:text-slate-200">
                      Ask client: {item.question}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
