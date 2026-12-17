import React, { useMemo, useState } from 'react';
import { diffVersions, formatDiffSummary, formatVersionText, versionOutputs } from '../engine/versions.js';
import { formatBriefAsText, formatChecklistAsText, formatQuestionsAsText } from '../engine/briefBuilder.js';

const card =
  'rounded-xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900';
const btn =
  'rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800';

const CATEGORY = {
  resolved: { label: 'Resolved', cls: 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200' },
  changed: { label: 'Changed', cls: 'bg-orange-100 text-orange-900 dark:bg-orange-950 dark:text-orange-200' },
  reopened: { label: 'Reopened', cls: 'bg-rose-100 text-rose-900 dark:bg-rose-950 dark:text-rose-200' },
  open: { label: 'Still open', cls: 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200' },
  unchanged: { label: 'Unchanged', cls: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300' },
};

const when = (iso) => {
  try {
    return new Date(iso).toLocaleString();
  } catch {
    return iso;
  }
};

function Cell({ snap }) {
  return (
    <div className="text-xs">
      <span className="font-semibold">{snap.status}</span>
      {snap.quotes.length > 0 && (
        <span className="ml-1">
          {snap.quotes.map((q, i) => (
            <q key={`${q}-${i}`} className="mr-1 rounded bg-slate-100 px-1 font-mono dark:bg-slate-800">
              {q}
            </q>
          ))}
        </span>
      )}
      {snap.manualEdit !== undefined && (
        <span className="ml-1 rounded bg-blue-50 px-1 text-blue-900 dark:bg-blue-950/60 dark:text-blue-200">
          edited: {snap.manualEdit}
        </span>
      )}
    </div>
  );
}

function VersionView({ version, onCopy, onClose }) {
  const out = useMemo(() => versionOutputs(version), [version]);
  return (
    <div className="mt-3 rounded-lg border border-blue-200 bg-blue-50/40 p-4 dark:border-blue-900 dark:bg-blue-950/20" aria-label={`Version ${version.number} (read-only)`} role="region">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
          Version {version.number}: {version.label} <span className="font-normal text-slate-500">(read-only)</span>
        </h3>
        <div className="flex flex-wrap gap-1.5">
          <button type="button" className={btn} onClick={() => onCopy(formatBriefAsText(out.briefFields), `Version ${version.number} brief`)}>Copy brief</button>
          <button type="button" className={btn} onClick={() => onCopy(formatChecklistAsText(out.checklist), `Version ${version.number} checklist`)}>Copy checklist</button>
          <button type="button" className={btn} onClick={() => onCopy(formatQuestionsAsText(out.questions), `Version ${version.number} questions`)}>Copy questions</button>
          <button type="button" className={btn} onClick={() => onCopy(formatVersionText(version, out, { markdown: true }), `Version ${version.number} as Markdown`)}>Copy all as Markdown</button>
          <button type="button" className={btn} onClick={onClose}>Close</button>
        </div>
      </div>
      <dl className="mt-3 grid gap-x-4 gap-y-1 text-xs sm:grid-cols-2">
        {out.briefFields.map((f) => (
          <div key={f.key} className="flex gap-1">
            <dt className="font-semibold text-slate-700 dark:text-slate-300">{f.label}:</dt>
            <dd className={f.confirmed ? 'text-slate-900 dark:text-white' : 'italic text-slate-500'}>{f.value}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-3 text-xs font-semibold text-slate-700 dark:text-slate-300">
        Checklist ({out.checklist.length}) · Open questions ({out.questions.length})
      </p>
      <ol className="mt-1 list-decimal space-y-0.5 pl-5 text-xs text-slate-700 dark:text-slate-300">
        {out.questions.map((q) => (
          <li key={q.id}>{q.question}</li>
        ))}
      </ol>
      {version.replyText && (
        <details className="mt-3 text-xs">
          <summary className="cursor-pointer font-semibold">Client reply used for this version</summary>
          <pre className="mt-1 whitespace-pre-wrap rounded bg-white p-2 font-sans dark:bg-slate-950">{version.replyText}</pre>
        </details>
      )}
    </div>
  );
}

export function VersionHistory({ chain, onRestore, onCopy, onDeleteAll, confirmDelete, onCancelDelete, busy }) {
  const versions = chain?.versions || [];
  const latest = versions[versions.length - 1];
  const [viewing, setViewing] = useState(null);
  const [aNum, setANum] = useState(1);
  const [bNum, setBNum] = useState(null);
  const [showUnchanged, setShowUnchanged] = useState(false);

  const a = versions.find((v) => v.number === aNum) || versions[0];
  const b = versions.find((v) => v.number === (bNum ?? latest?.number)) || latest;
  const diff = useMemo(() => (a && b && a !== b ? diffVersions(a, b) : null), [a, b]);
  const viewed = versions.find((v) => v.number === viewing);

  return (
    <section aria-labelledby="version-history-heading" className={card}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 id="version-history-heading" className="text-base font-semibold text-slate-900 dark:text-white">
            8. Version history
          </h2>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            Version 1 is the original review; each applied reply adds a version. Steps 4–6 always show the latest version.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {confirmDelete ? (
            <>
              <span className="text-xs font-semibold text-rose-800 dark:text-rose-200">Delete all versions and the stored request from this browser?</span>
              <button type="button" className="rounded-lg bg-rose-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-rose-700" onClick={onDeleteAll}>
                Yes, delete everything
              </button>
              <button type="button" className={btn} onClick={onCancelDelete}>Cancel</button>
            </>
          ) : (
            <button type="button" className={btn} onClick={onDeleteAll} disabled={!chain}>
              Delete all local data
            </button>
          )}
        </div>
      </div>

      {!chain ? (
        <p className="mt-3 rounded-lg border border-dashed border-slate-300 p-3 text-center text-xs text-slate-500 dark:border-slate-700 dark:text-slate-400">
          No versions yet. Paste a client reply in step 7 and apply it to create version 2.
        </p>
      ) : (
        <>
          <ol className="mt-3 space-y-1.5" aria-label="Versions">
            {versions.map((v) => {
              const open = versionOutputs(v).questions.length;
              return (
                <li key={v.number} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm dark:border-slate-800">
                  <span>
                    <span className="font-semibold text-slate-900 dark:text-white">Version {v.number}</span>
                    {v.number === latest.number && <span className="ml-1 rounded-full bg-blue-100 px-1.5 text-[11px] font-semibold text-blue-900 dark:bg-blue-950 dark:text-blue-200">current</span>}
                    <span className="ml-2 text-slate-700 dark:text-slate-300">{v.label}</span>
                    <span className="ml-2 text-xs text-slate-500 dark:text-slate-400">
                      {when(v.createdAt)} · {v.applied.length} change{v.applied.length === 1 ? '' : 's'} · {open} open question{open === 1 ? '' : 's'}
                    </span>
                  </span>
                  <span className="flex gap-1.5">
                    <button type="button" className={btn} aria-pressed={viewing === v.number} onClick={() => setViewing(viewing === v.number ? null : v.number)}>
                      {viewing === v.number ? 'Hide' : `View version ${v.number}`}
                    </button>
                    {v.number !== latest.number && (
                      <button type="button" className={btn} disabled={busy} onClick={() => onRestore(v.number)}>
                        Restore as new version
                      </button>
                    )}
                  </span>
                </li>
              );
            })}
          </ol>

          {viewed && <VersionView version={viewed} onCopy={onCopy} onClose={() => setViewing(null)} />}

          {versions.length > 1 && (
            <div className="mt-5 border-t border-slate-200 pt-4 dark:border-slate-800">
              <div className="flex flex-wrap items-end gap-2">
                <h3 className="mr-2 text-sm font-semibold text-slate-900 dark:text-white">Compare versions</h3>
                <label className="text-xs">
                  From
                  <select aria-label="Compare from version" value={a.number} onChange={(e) => setANum(Number(e.target.value))} className="ml-1 rounded-md border border-slate-300 bg-white px-1.5 py-1 dark:border-slate-700 dark:bg-slate-950">
                    {versions.map((v) => (
                      <option key={v.number} value={v.number}>Version {v.number}</option>
                    ))}
                  </select>
                </label>
                <label className="text-xs">
                  To
                  <select aria-label="Compare to version" value={b.number} onChange={(e) => setBNum(Number(e.target.value))} className="ml-1 rounded-md border border-slate-300 bg-white px-1.5 py-1 dark:border-slate-700 dark:bg-slate-950">
                    {versions.map((v) => (
                      <option key={v.number} value={v.number}>Version {v.number}</option>
                    ))}
                  </select>
                </label>
                <label className="flex items-center gap-1 text-xs">
                  <input type="checkbox" checked={showUnchanged} onChange={(e) => setShowUnchanged(e.target.checked)} /> Show unchanged
                </label>
                {diff && (
                  <button type="button" className={btn} onClick={() => onCopy(formatDiffSummary(diff, a, b), 'Change summary')}>
                    Copy &quot;What changed&quot; summary
                  </button>
                )}
              </div>

              {!diff ? (
                <p className="mt-2 text-xs text-slate-500">Choose two different versions to compare.</p>
              ) : (
                <>
                  <p className="mt-2 text-xs text-slate-700 dark:text-slate-300" data-testid="diff-counts">
                    {diff.counts.resolved} resolved · {diff.counts.changed} changed · {diff.counts.reopened} reopened · {diff.counts.open} still open · {diff.counts.newScope} new scope
                  </p>
                  <div className="mt-2 overflow-x-auto">
                    <table className="w-full text-left text-xs" aria-label={`Differences between version ${a.number} and version ${b.number}`}>
                      <thead className="text-[11px] uppercase text-slate-500">
                        <tr>
                          <th scope="col" className="py-1 pr-2">Decision</th>
                          <th scope="col" className="py-1 pr-2">Version {a.number}</th>
                          <th scope="col" className="py-1 pr-2">Version {b.number}</th>
                          <th scope="col" className="py-1">Result</th>
                        </tr>
                      </thead>
                      <tbody>
                        {diff.rows
                          .filter((r) => showUnchanged || r.category !== 'unchanged')
                          .map((r) => (
                            <tr key={r.key} className="border-t border-slate-100 align-top dark:border-slate-800">
                              <th scope="row" className="py-1.5 pr-2 font-medium">{r.title}</th>
                              <td className="py-1.5 pr-2"><Cell snap={r.from} /></td>
                              <td className="py-1.5 pr-2"><Cell snap={r.to} /></td>
                              <td className="py-1.5">
                                <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${CATEGORY[r.category].cls}`}>{CATEGORY[r.category].label}</span>
                              </td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                  </div>
                  {diff.newScope.length > 0 && (
                    <div className="mt-2 text-xs">
                      <span className="font-semibold text-fuchsia-900 dark:text-fuchsia-200">New scope added:</span>{' '}
                      {diff.newScope.map((it) => (
                        <q key={it.id} className="mr-1 rounded bg-fuchsia-50 px-1 font-mono dark:bg-fuchsia-950/50">{it.quote}</q>
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
}
