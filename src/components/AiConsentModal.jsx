import React from 'react';
import { useModalFocus } from './useModalFocus.js';
import { providerList } from '../api/aiMessages.js';

export function AiConsentModal({ open, onConfirm, onCancel, providers = [] }) {
  const dialogRef = useModalFocus(open, onCancel);
  if (!open) return null;

  return (
    <div
      ref={dialogRef}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-labelledby="ai-consent-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
    >
      <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-5 shadow-xl dark:border-slate-700 dark:bg-slate-900">
        <h3
          id="ai-consent-title"
          className="text-base font-bold text-slate-900 dark:text-white"
        >
          Enable Optional AI Extraction?
        </h3>
        <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
          By default, BriefReady runs 100% locally in your browser and never sends your text anywhere.
        </p>
        <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
          If you enable AI Assist, your pasted request will be sent to the server-side{' '}
          <code className="rounded bg-slate-100 px-1 py-0.5 dark:bg-slate-800">/api/extract</code>{' '}
          proxy (so API keys stay off your browser). Every AI proposal still passes through the exact verbatim quote validator before appearing.
        </p>
        {providers.length > 0 && (
          <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300" data-testid="ai-consent-providers">
            {providers.length === 1 ? (
              <>The server sends it to <strong>{providerList(providers)}</strong>.</>
            ) : (
              <>
                The server tries {providers.length} AI providers in turn, so your text may be sent to{' '}
                <strong>{providerList(providers)}</strong>, whichever answers (one after another if the first is busy or fails).
              </>
            )}{' '}
            On free API tiers a provider may keep or use the text under its own terms, so do not send confidential requests.
          </p>
        )}
        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            Keep AI OFF
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
          >
            Allow & Enable AI Assist
          </button>
        </div>
      </div>
    </div>
  );
}
