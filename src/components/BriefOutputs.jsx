import React, { useState } from 'react';
import { questionQuotes } from '../engine/briefBuilder.js';

const PRIORITY_STYLES = {
  // "blocking" is kept for briefs saved before question priorities were simplified.
  blocking:
    'border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-200',
  high:
    'border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-200',
  medium:
    'border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-200',
  'low-medium':
    'border-slate-300 bg-slate-100 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200',
  low:
    'border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400',
};

export function BriefOutputs({
  hasAnalysedContent,
  briefFields,
  onUpdateBriefField,
  onResetEdits,
  hasManualEdits,
  checklist,
  onToggleChecklistItem,
  onUpdateChecklistText,
  onRemoveChecklistItem,
  onAddChecklistItem,
  questions,
  onUpdateQuestionText,
  onRemoveQuestion,
  onAddQuestion,
  onCopyBrief,
  onCopyChecklist,
  onCopyQuestions,
  dbAvailable,
  backendOnline,
  onOpenSaveModal,
  savedBriefInfo,
  onCopyPrivateLink,
  onDeleteSavedBrief,
  deletingBrief,
  questionnairePanel = null,
}) {
  const [newChecklistText, setNewChecklistText] = useState('');
  const [newQuestionText, setNewQuestionText] = useState('');

  const handleAddChecklist = (e) => {
    e.preventDefault();
    if (!newChecklistText.trim()) return;
    onAddChecklistItem(newChecklistText.trim());
    setNewChecklistText('');
  };

  const handleAddQuestion = (e) => {
    e.preventDefault();
    if (!newQuestionText.trim()) return;
    onAddQuestion(newQuestionText.trim());
    setNewQuestionText('');
  };

  const saveDisabledReason = !hasAnalysedContent
    ? 'Paste and review a request first before saving a brief.'
    : !backendOnline
      ? 'Save brief unavailable (backend offline)'
      : !dbAvailable
        ? 'Save brief unavailable (PostgreSQL database offline)'
        : '';

  const canSave = hasAnalysedContent && dbAvailable;

  return (
    <div className="space-y-5">
      {/* 4. Draft brief */}
      <section
        aria-labelledby="draft-brief-heading"
        className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2
              id="draft-brief-heading"
              className="text-base font-semibold text-slate-900 dark:text-white"
            >
              4. Draft brief
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Built from confirmed details only. Every unresolved field reads “To be confirmed”. All fields are editable.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {hasManualEdits && (
              <button
                type="button"
                onClick={onResetEdits}
                className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                Reset edits
              </button>
            )}
            <button
              type="button"
              data-testid="save-brief-btn"
              onClick={onOpenSaveModal}
              disabled={!canSave}
              title={canSave ? 'Save brief to an expiring private link' : saveDisabledReason}
              className="rounded-lg border border-emerald-600 bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:border-slate-300 disabled:bg-slate-200 disabled:text-slate-500 dark:disabled:border-slate-700 dark:disabled:bg-slate-800 dark:disabled:text-slate-400"
            >
              Save brief
            </button>
            <button
              type="button"
              onClick={onCopyBrief}
              disabled={!hasAnalysedContent}
              title={
                hasAnalysedContent
                  ? 'Copy formatted draft brief to clipboard'
                  : 'Paste and review a request first to copy the brief.'
              }
              className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500 dark:disabled:bg-slate-800 dark:disabled:text-slate-400"
            >
              Copy Brief
            </button>
          </div>
        </div>

        {!canSave && hasAnalysedContent && (
          <p
            data-testid="save-unavailable-note"
            className="mt-2 text-xs text-slate-500 dark:text-slate-400"
          >
            {saveDisabledReason} — editing and copying still work 100% locally.
          </p>
        )}

        {savedBriefInfo && (
          <div
            data-testid="saved-brief-banner"
            className="mt-3 rounded-lg border border-emerald-300 bg-emerald-50 p-3 text-xs dark:border-emerald-800 dark:bg-emerald-950/40"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <strong className="text-emerald-900 dark:text-emerald-200">
                {savedBriefInfo.justCreated
                  ? 'Private link created (shown once — copy it now)'
                  : 'Viewing saved brief'}
              </strong>
              <span className="text-[11px] text-emerald-800 dark:text-emerald-300">
                Expires {new Date(savedBriefInfo.expiresAt).toLocaleDateString()}
              </span>
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <input
                type="text"
                readOnly
                value={savedBriefInfo.shareUrl}
                aria-label="Private brief share link"
                className="flex-1 rounded border border-emerald-300 bg-white px-2.5 py-1 font-mono text-[11px] text-slate-800 dark:border-emerald-700 dark:bg-slate-950 dark:text-slate-100"
              />
              <button
                type="button"
                onClick={() => onCopyPrivateLink(savedBriefInfo.shareUrl)}
                className="rounded bg-emerald-700 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-800"
              >
                Copy Link
              </button>
              <button
                type="button"
                data-testid="delete-saved-brief-btn"
                onClick={() => onDeleteSavedBrief(savedBriefInfo.token)}
                disabled={deletingBrief}
                className="rounded border border-rose-400 bg-white px-2.5 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50 dark:border-rose-700 dark:bg-slate-900 dark:text-rose-300"
              >
                {deletingBrief ? 'Deleting...' : 'Delete'}
              </button>
            </div>
          </div>
        )}

        {!hasAnalysedContent ? (
          <div className="mt-3 rounded-lg border border-dashed border-slate-300 bg-slate-50 p-6 text-center text-xs text-slate-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-400">
            Paste a request above to generate an editable draft brief.
          </div>
        ) : (
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
            {briefFields.map((field) => {
              const isTbc = field.value.trim() === 'To be confirmed';
              const isNoneStated = field.value.trim() === 'None stated';
              return (
                <div key={field.key} className="space-y-1">
                  <div className="flex items-center justify-between">
                    <label
                      htmlFor={`brief-field-${field.key}`}
                      className="text-xs font-semibold text-slate-700 dark:text-slate-200"
                    >
                      {field.label}
                    </label>
                    <span
                      className={`text-[11px] font-medium ${
                        isTbc || isNoneStated
                          ? 'text-slate-500 dark:text-slate-400'
                          : 'text-emerald-700 dark:text-emerald-300'
                      }`}
                    >
                      {isTbc ? 'Unresolved' : isNoneStated ? 'None stated' : 'Confirmed'}
                    </span>
                  </div>
                  <input
                    id={`brief-field-${field.key}`}
                    type="text"
                    value={field.value}
                    onChange={(e) => onUpdateBriefField(field.key, e.target.value)}
                    className={`w-full rounded-lg border px-3 py-1.5 text-sm focus:border-blue-500 focus:outline-none ${
                      isTbc
                        ? 'border-slate-200 bg-slate-50 italic text-slate-500 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-400'
                        : 'border-emerald-300 bg-emerald-50/40 font-medium text-slate-900 dark:border-emerald-800 dark:bg-emerald-950/20 dark:text-slate-100'
                    }`}
                  />
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* 5. Deliverables checklist */}
      <section
        aria-labelledby="deliverables-checklist-heading"
        className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2
              id="deliverables-checklist-heading"
              className="text-base font-semibold text-slate-900 dark:text-white"
            >
              5. Deliverables checklist
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Generated strictly from confirmed scope details.
            </p>
          </div>
          <button
            type="button"
            onClick={onCopyChecklist}
            disabled={!hasAnalysedContent}
            title={
              hasAnalysedContent
                ? 'Copy deliverables checklist to clipboard'
                : 'Paste and review a request first to copy the checklist.'
            }
            className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500 dark:disabled:bg-slate-800 dark:disabled:text-slate-400"
          >
            Copy Checklist
          </button>
        </div>

        {!hasAnalysedContent ? (
          <div className="mt-3 rounded-lg border border-dashed border-slate-300 bg-slate-50 p-5 text-center text-xs text-slate-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-400">
            Paste a request above to build a deliverables checklist from confirmed details.
          </div>
        ) : (
          <>
            {checklist.length === 0 ? (
              <div className="mt-3 rounded-lg border border-dashed border-slate-300 bg-slate-50 p-4 text-center text-xs text-slate-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-400">
                No confirmed deliverables yet — confirm scope with the client or add items manually below.
              </div>
            ) : (
              <ul className="mt-3 space-y-2">
                {checklist.map((item) => (
                  <li key={item.id} className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={item.done}
                      onChange={() => onToggleChecklistItem(item.id)}
                      aria-label={`Mark "${item.text}" complete`}
                      className="h-4 w-4 rounded border-slate-300 text-blue-600"
                    />
                    <input
                      type="text"
                      value={item.text}
                      onChange={(e) => onUpdateChecklistText(item.id, e.target.value)}
                      aria-label="Editable deliverable item"
                      className={`flex-1 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs text-slate-800 focus:border-blue-500 focus:bg-white focus:outline-none dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200 ${
                        item.done ? 'line-through opacity-60' : ''
                      }`}
                    />
                    <button
                      type="button"
                      onClick={() => onRemoveChecklistItem(item.id)}
                      aria-label="Remove deliverable item"
                      className="rounded px-2 py-1 text-xs text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/50"
                    >
                      ✕
                    </button>
                  </li>
                ))}
              </ul>
            )}

            <form onSubmit={handleAddChecklist} className="mt-3 flex gap-2">
              <input
                type="text"
                value={newChecklistText}
                onChange={(e) => setNewChecklistText(e.target.value)}
                placeholder="Add custom deliverable item..."
                aria-label="New deliverable item"
                className="flex-1 rounded-lg border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
              <button
                type="submit"
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                Add
              </button>
            </form>
          </>
        )}
      </section>

      {/* 6. Questions for the client */}
      <section
        aria-labelledby="client-questions-heading"
        className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2
              id="client-questions-heading"
              className="text-base font-semibold text-slate-900 dark:text-white"
            >
              6. Questions for the client
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              One question per open decision, high priority first. Edit before copying to send to your client.
            </p>
          </div>
          <button
            type="button"
            onClick={onCopyQuestions}
            disabled={!hasAnalysedContent}
            title={
              hasAnalysedContent
                ? 'Copy prioritized client questions to clipboard'
                : 'Paste and review a request first to copy client questions.'
            }
            className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500 dark:disabled:bg-slate-800 dark:disabled:text-slate-400"
          >
            Copy Questions
          </button>
        </div>

        {!hasAnalysedContent ? (
          <div className="mt-3 rounded-lg border border-dashed border-slate-300 bg-slate-50 p-5 text-center text-xs text-slate-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-400">
            Questions will appear after you review a request.
          </div>
        ) : (
          <>
            {questions.length === 0 ? (
              <div className="mt-3 rounded-lg border border-dashed border-emerald-300 bg-emerald-50/40 p-4 text-center text-xs text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-200">
                No open questions for the client.
              </div>
            ) : (
              <ol className="mt-3 space-y-2">
                {questions.map((q, index) => (
                  <li
                    key={q.id}
                    className="flex items-start gap-2 rounded-lg border border-slate-200 bg-slate-50/60 p-2 dark:border-slate-800 dark:bg-slate-950/60"
                  >
                    <span className="mt-1 text-xs font-bold text-slate-500 dark:text-slate-400">
                      {index + 1}.
                    </span>
                    <div className="flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`rounded border px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                            PRIORITY_STYLES[q.priority] || PRIORITY_STYLES.medium
                          }`}
                        >
                          {q.priority}
                        </span>
                        {questionQuotes(q).length > 0 && (
                          <span className="text-[11px] text-slate-500 dark:text-slate-400">
                            re: {questionQuotes(q).map((r) => `“${r}”`).join(', ')}
                          </span>
                        )}
                      </div>
                      <input
                        type="text"
                        value={q.question}
                        onChange={(e) => onUpdateQuestionText(q.id, e.target.value)}
                        aria-label={`Editable client question ${index + 1}`}
                        className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => onRemoveQuestion(q.id)}
                      aria-label={`Remove question ${index + 1}`}
                      className="mt-1 rounded px-2 py-1 text-xs text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/50"
                    >
                      ✕
                    </button>
                  </li>
                ))}
              </ol>
            )}

            <form onSubmit={handleAddQuestion} className="mt-3 flex gap-2">
              <input
                type="text"
                value={newQuestionText}
                onChange={(e) => setNewQuestionText(e.target.value)}
                placeholder="Add another client question..."
                aria-label="New client question"
                className="flex-1 rounded-lg border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
              <button
                type="submit"
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                Add
              </button>
            </form>

            {questionnairePanel}
          </>
        )}
      </section>
    </div>
  );
}
