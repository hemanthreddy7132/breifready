import React from 'react';
import results from '../../benchmark/results.json';

const pct = (x) => (x == null ? 'n/a' : `${(x * 100).toFixed(1)}%`);

const DECISION_LABELS = {
  deliverable: 'Deliverable',
  platform: 'Platform',
  pageCount: 'Pages / screens',
  featureList: 'Feature list',
  deadline: 'Deadline',
  budget: 'Budget',
  contentSupply: 'Content supply',
  designStyle: 'Design style',
  hostingDomain: 'Hosting & domain',
  usersRoles: 'Users & roles',
  definitionOfDone: 'Definition of done',
  revisions: 'Revisions',
};

/**
 * Shows the committed benchmark results (benchmark/results.json). Read-only and offline:
 * the numbers are produced by benchmark/make-report.mjs, and a test fails if they go stale.
 */
export function AccuracyPanel({ data = results }) {
  const { heldout, tuning, alwaysMissing, targets } = data;
  const rows = [
    {
      label: 'Decision accuracy',
      hint: 'Correct Confirmed/Missing status across all 12 decisions',
      held: heldout.decisionAccuracy,
      tune: tuning.decisionAccuracy,
      ref: alwaysMissing?.heldout?.decisionAccuracy,
      target: targets.decisionAccuracy,
    },
    {
      label: 'Confirmed-item precision',
      hint: 'Confirmed items backed by the client’s own words',
      held: heldout.confirmedPrecision,
      tune: tuning.confirmedPrecision,
      ref: null,
      target: targets.confirmedPrecision,
    },
    {
      label: 'Decision F1',
      hint: 'Balance of finding settled decisions and not inventing them',
      held: heldout.decisionF1,
      tune: tuning.decisionF1,
      ref: alwaysMissing?.heldout?.decisionF1,
      target: targets.decisionF1,
    },
  ];
  const weakest = Object.entries(heldout.perDecision)
    .filter(([, c]) => c.f1 != null)
    .sort((a, b) => a[1].f1 - b[1].f1)
    .slice(0, 3);

  return (
    <section
      aria-labelledby="accuracy-heading"
      className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900"
    >
      <details>
        <summary className="cursor-pointer list-none">
          <h2 id="accuracy-heading" className="inline text-base font-semibold text-slate-900 dark:text-white">
            How accurate is the extractor?
          </h2>
          <span className="ml-2 text-sm text-slate-600 dark:text-slate-300">
            {pct(heldout.decisionAccuracy)} decision accuracy on {heldout.requests} held-out requests
          </span>
        </summary>

        <div className="mt-4 space-y-4 text-sm text-slate-700 dark:text-slate-300">
          <div className="overflow-x-auto">
            <table className="w-full text-left" aria-label="Benchmark results">
              <thead className="text-xs uppercase text-slate-500 dark:text-slate-400">
                <tr>
                  <th scope="col" className="py-1 pr-3">Metric</th>
                  <th scope="col" className="py-1 pr-3">Held-out ({heldout.requests})</th>
                  <th scope="col" className="py-1 pr-3">Tuning ({tuning.requests})</th>
                  <th scope="col" className="py-1 pr-3">Always “Missing”</th>
                  <th scope="col" className="py-1">Target</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.label} className="border-t border-slate-100 dark:border-slate-800">
                    <th scope="row" className="py-2 pr-3 font-medium text-slate-900 dark:text-white">
                      {r.label}
                      <span className="block text-xs font-normal text-slate-500 dark:text-slate-400">{r.hint}</span>
                    </th>
                    <td className="py-2 pr-3 font-semibold text-slate-900 dark:text-white">
                      {pct(r.held)}
                      <span className="ml-1 text-xs font-normal">
                        {r.held >= r.target ? '(target met)' : '(target not met)'}
                      </span>
                    </td>
                    <td className="py-2 pr-3">{pct(r.tune)}</td>
                    <td className="py-2 pr-3">{pct(r.ref)}</td>
                    <td className="py-2">≥ {pct(r.target)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <p>
            <span className="font-medium text-slate-900 dark:text-white">Weakest decisions (held-out F1): </span>
            {weakest.map(([k, c]) => `${DECISION_LABELS[k] || k} ${pct(c.f1)}`).join(', ')}.
          </p>

          <p className="text-xs text-slate-500 dark:text-slate-400">
            Trust the held-out column: the extractor was tuned only on the tuning requests, and the
            held-out ones were scored once at the end. All {heldout.requests + tuning.requests} requests
            and their labels were written by the AI coding agent, not collected from real clients.
            Dataset v{data.datasetVersion}; {data.heldoutFailures.length} held-out errors are listed in
            benchmark/REPORT.md.
          </p>
        </div>
      </details>
    </section>
  );
}
