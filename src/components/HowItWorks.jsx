import React from 'react';

const STEPS = [
  ['Paste', "the client's request (or try a sample)."],
  ['Review', 'what is confirmed, unclear or missing — every fact quotes the client.'],
  ['Answer the client', 'with the questions, or a private questionnaire link.'],
  ['Track versions', 'as replies come in: accept, compare, copy what changed.'],
];

/** A short orientation strip shown above step 1. */
export function HowItWorks() {
  const trySamples = () => {
    const el = document.getElementById('sample-requests');
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    el.focus({ preventScroll: true });
  };

  return (
    <section
      aria-labelledby="how-it-works-heading"
      className="rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-sm dark:border-slate-800 dark:bg-slate-900"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="how-it-works-heading" className="text-sm font-semibold text-slate-900 dark:text-white">
          How it works
        </h2>
        <button
          type="button"
          onClick={trySamples}
          className="rounded-lg border border-blue-300 bg-blue-50 px-2.5 py-1 text-xs font-semibold text-blue-900 hover:bg-blue-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:border-blue-800 dark:bg-blue-950/50 dark:text-blue-100 dark:hover:bg-blue-900/60"
        >
          Try it in 60 seconds: pick a sample below, then &quot;Use sample client reply&quot; in step 7
        </button>
      </div>
      <ol className="mt-2 grid gap-2 text-xs text-slate-700 dark:text-slate-300 sm:grid-cols-2 lg:grid-cols-4">
        {STEPS.map(([title, text], i) => (
          <li key={title} className="flex gap-2">
            <span
              aria-hidden="true"
              className="flex h-5 w-5 flex-none items-center justify-center rounded-full bg-blue-600 text-[11px] font-bold text-white"
            >
              {i + 1}
            </span>
            <span>
              <span className="font-semibold text-slate-900 dark:text-white">{title}</span> {text}
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}
