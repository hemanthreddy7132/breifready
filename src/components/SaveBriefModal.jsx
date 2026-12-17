import React, { useState } from 'react';
import { useModalFocus } from './useModalFocus.js';

export function SaveBriefModal({
  open,
  hasOriginalRequest,
  saving,
  error,
  onConfirm,
  onCancel,
}) {
  const [includeOriginal, setIncludeOriginal] = useState(false);
  const dialogRef = useModalFocus(open, onCancel, { canCancel: !saving });

  if (!open) return null;

  return (
    <div
      ref={dialogRef}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-labelledby="save-brief-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
    >
      <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-5 shadow-xl dark:border-slate-700 dark:bg-slate-900">
        <h3
          id="save-brief-modal-title"
          className="text-base font-bold text-slate-900 dark:text-white"
        >
          Save Brief to Private Link?
        </h3>
        <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
          Consent notice: Saving sends your edited Draft Brief, Deliverables Checklist, and Client Questions to the PostgreSQL database under a random unguessable token. Saved records automatically expire and are deleted after <strong>30 days</strong>.
        </p>

        <label className="mt-3 flex cursor-pointer items-start gap-2 rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-xs dark:border-slate-800 dark:bg-slate-950">
          <input
            type="checkbox"
            checked={includeOriginal}
            onChange={(e) => setIncludeOriginal(e.target.checked)}
            disabled={!hasOriginalRequest || saving}
            className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600"
          />
          <span className="text-slate-700 dark:text-slate-300">
            Also save the original pasted client request (optional — unchecked by default)
          </span>
        </label>

        {error && (
          <div
            role="alert"
            className="mt-3 rounded-lg border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-900 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-200"
          >
            {error}
          </div>
        )}

        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            disabled={saving}
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => onConfirm(includeOriginal)}
            disabled={saving}
            className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
          >
            {saving ? 'Saving...' : 'Agree & Save Brief'}
          </button>
        </div>
      </div>
    </div>
  );
}
