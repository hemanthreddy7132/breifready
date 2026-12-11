import React from 'react';
import { PROJECT_TYPES } from '../data/optionMenus.js';

export function GuidedOptions({
  detectedTypeInfo,
  selectedTypeId,
  onSelectTypeId,
  chosenOptionIds,
  onToggleOption,
  onClearChosen,
  onCopyChosen,
  hasAnalysedContent,
}) {
  const activeType =
    PROJECT_TYPES.find((p) => p.id === (selectedTypeId || detectedTypeInfo.projectType.id)) ||
    detectedTypeInfo.projectType;

  const allOptions = activeType.groups.flatMap((g) => g.options);
  const chosenOptions = allOptions.filter((opt) => chosenOptionIds.has(opt.id));
  const chosenPagesCount = chosenOptions.reduce(
    (sum, opt) => sum + (opt.pageCountContribution || 0),
    0
  );

  return (
    <section
      aria-labelledby="guided-options-heading"
      className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2
              id="guided-options-heading"
              className="text-base font-semibold text-slate-900 dark:text-white"
            >
              3. Suggested options
            </h2>
            <span className="rounded-full border border-sky-300 bg-sky-50 px-2 py-0.5 text-[11px] font-semibold text-sky-800 dark:border-sky-700 dark:bg-sky-950/60 dark:text-sky-200">
              Suggested
            </span>
          </div>
          <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
            Curated options for open decisions. Suggested options are NEVER added to the brief automatically — ticked items go only to “Chosen by user”.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <label
            htmlFor="project-type-select"
            className="text-xs font-medium text-slate-600 dark:text-slate-300"
          >
            Project type:
          </label>
          <select
            id="project-type-select"
            value={activeType.id}
            onChange={(e) => onSelectTypeId(e.target.value)}
            className="rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-800 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
          >
            {PROJECT_TYPES.map((pt) => (
              <option key={pt.id} value={pt.id}>
                {pt.label}
                {pt.id === detectedTypeInfo.projectType.id && !detectedTypeInfo.isDefault
                  ? ' (Detected)'
                  : ''}
              </option>
            ))}
          </select>
        </div>
      </div>

      {!hasAnalysedContent && (
        <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
          Paste a request above to auto-detect the project type, or browse optional suggestions below.
        </p>
      )}

      {!detectedTypeInfo.isDefault && detectedTypeInfo.matchedKeywords.length > 0 && (
        <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
          Detected <strong className="text-slate-700 dark:text-slate-200">{detectedTypeInfo.projectType.label}</strong> from keywords:{' '}
          {detectedTypeInfo.matchedKeywords.slice(0, 5).map((kw) => `"${kw}"`).join(', ')}.
        </p>
      )}

      <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
        {/* Option Menus */}
        <div className="space-y-3">
          {activeType.groups.map((group) => (
            <div
              key={group.title}
              className="rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950/60"
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-700 dark:text-slate-300">
                  {group.title}
                </h3>
                <span className="rounded bg-sky-100 px-1.5 py-0.5 text-[10px] font-semibold text-sky-800 dark:bg-sky-950 dark:text-sky-200">
                  Suggested
                </span>
              </div>

              <ul className="mt-2 space-y-1.5">
                {group.options.map((opt) => {
                  const checked = chosenOptionIds.has(opt.id);
                  return (
                    <li key={opt.id}>
                      <label className="flex cursor-pointer items-start gap-2 rounded p-1 text-xs hover:bg-white dark:hover:bg-slate-900">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => onToggleOption(opt.id)}
                          className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                        />
                        <span className="flex-1">
                          <span className="font-medium text-slate-800 dark:text-slate-200">
                            {opt.label}
                          </span>
                          {opt.note && (
                            <span className="ml-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                              ({opt.note})
                            </span>
                          )}
                        </span>
                      </label>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>

        {/* Separate "Chosen by user" section */}
        <div
          aria-labelledby="chosen-by-user-heading"
          className="flex flex-col justify-between rounded-lg border-2 border-dashed border-blue-300 bg-blue-50/40 p-3.5 dark:border-blue-800 dark:bg-blue-950/20"
        >
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3
                id="chosen-by-user-heading"
                className="text-sm font-semibold text-slate-900 dark:text-white"
              >
                Chosen by user
              </h3>
              <span className="rounded-full bg-blue-600 px-2.5 py-0.5 text-xs font-bold text-white">
                {chosenPagesCount} {chosenPagesCount === 1 ? 'page/screen' : 'pages/screens'} chosen
              </span>
            </div>
            <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
              Your selected proposals to confirm with the client. Kept separate from client-confirmed facts.
            </p>

            {chosenOptions.length === 0 ? (
              <p className="mt-4 text-xs italic text-slate-500 dark:text-slate-400">
                No suggested options ticked yet. Tick any page, screen, or feature on the left to build a proposal list.
              </p>
            ) : (
              <ul className="mt-3 space-y-1.5">
                {chosenOptions.map((opt) => (
                  <li
                    key={opt.id}
                    className="flex items-center justify-between gap-2 rounded-md border border-blue-200 bg-white px-2.5 py-1.5 text-xs dark:border-blue-900 dark:bg-slate-900"
                  >
                    <span className="font-medium text-slate-800 dark:text-slate-100">
                      {opt.label}
                    </span>
                    <button
                      type="button"
                      onClick={() => onToggleOption(opt.id)}
                      className="text-[11px] font-medium text-rose-600 hover:underline dark:text-rose-400"
                    >
                      Remove
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-blue-200 pt-3 dark:border-blue-900">
            <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
              {chosenOptions.length} option{chosenOptions.length === 1 ? '' : 's'} selected
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={onClearChosen}
                disabled={chosenOptions.length === 0}
                className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              >
                Clear choices
              </button>
              <button
                type="button"
                onClick={() => onCopyChosen(chosenOptions, chosenPagesCount)}
                disabled={chosenOptions.length === 0}
                className="rounded-md bg-blue-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-40"
              >
                Copy Chosen
              </button>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
