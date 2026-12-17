import React from 'react';
import { MAX_REPLY_CHARS } from '../engine/replyMatcher.js';

const card =
  'rounded-xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900';
const btn =
  'rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800';
const primary =
  'rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50';

const STATUS_STYLES = {
  Confirmed: 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200',
  Unclear: 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-200',
  Missing: 'border-slate-300 bg-slate-50 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200',
  Removed: 'border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-200',
};

function StatusBadge({ status }) {
  return (
    <span className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${STATUS_STYLES[status] || STATUS_STYLES.Missing}`}>
      {status}
    </span>
  );
}

function Quotes({ quotes, from = 'reply' }) {
  if (!quotes?.length) return <span className="text-slate-500 dark:text-slate-400">(nothing quoted)</span>;
  return (
    <span>
      {quotes.map((q, i) => (
        <q
          key={`${q}-${i}`}
          data-quote-source={from}
          className="mr-1 rounded bg-slate-100 px-1 font-mono text-[12px] text-slate-900 dark:bg-slate-800 dark:text-slate-100"
        >
          {q}
        </q>
      ))}
    </span>
  );
}

function ChoiceButtons({ value, options, onChoose, label }) {
  return (
    <div className="flex flex-wrap gap-1" role="group" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={value === o.value}
          onClick={() => onChoose(value === o.value ? undefined : o.value)}
          className={`rounded-md border px-2.5 py-1 text-xs font-semibold ${
            value === o.value
              ? o.tone === 'good'
                ? 'border-emerald-600 bg-emerald-600 text-white'
                : 'border-slate-600 bg-slate-600 text-white'
              : 'border-slate-300 text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800'
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

const MATCHED_BY = {
  extractor: 'Found in the reply',
  'question-hint': 'Matched by question number',
  'label-hint': 'Matched by label',
  ai: 'Proposed by AI, quote verified',
};

function ProposalRow({ p, decision, onDecide, kind }) {
  const isChange = kind === 'change';
  return (
    <li className="rounded-lg border border-slate-200 p-3 dark:border-slate-800" data-testid={`proposal-${kind}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 space-y-1 text-sm">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-semibold text-slate-900 dark:text-white">{kind === 'newScope' ? p.title : p.title}</span>
            {kind === 'newScope' ? (
              <span className="rounded-full border border-fuchsia-300 bg-fuchsia-50 px-2 py-0.5 text-[11px] font-semibold text-fuchsia-800 dark:border-fuchsia-800 dark:bg-fuchsia-950/50 dark:text-fuchsia-200">
                New scope — not in the original request
              </span>
            ) : (
              <span className="flex items-center gap-1 text-xs text-slate-600 dark:text-slate-300">
                <StatusBadge status={p.fromStatus} />
                <span aria-hidden="true">→</span>
                <span className="sr-only">to</span>
                <StatusBadge status={p.toStatus} />
                {isChange && (
                  <span className="rounded-full border border-orange-400 bg-orange-50 px-2 py-0.5 text-[11px] font-bold text-orange-800 dark:border-orange-700 dark:bg-orange-950/50 dark:text-orange-200">
                    Changed
                  </span>
                )}
              </span>
            )}
          </div>
          {(isChange || p.fromQuotes?.length > 0) && kind !== 'newScope' && (
            <p className="text-xs text-slate-600 dark:text-slate-300">
              {isChange ? 'Before (version so far): ' : 'Before: '}
              <Quotes quotes={p.fromQuotes} from="version" />
            </p>
          )}
          <p className="text-xs text-slate-600 dark:text-slate-300">
            {isChange ? 'Client now says: ' : 'Client wrote: '}
            <Quotes quotes={p.quotes} />
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            {MATCHED_BY[p.matchedBy] || 'Found in the reply'}
            {p.note ? ` · ${p.note}` : ''}
          </p>
        </div>
        {isChange ? (
          <ChoiceButtons
            label={`Choose value for ${p.title}`}
            value={decision}
            onChoose={(v) => onDecide(p.id, v)}
            options={[
              { value: 'keep', label: 'Keep original' },
              { value: 'reply', label: p.change === 'remove' ? 'Remove it' : 'Use reply', tone: 'good' },
            ]}
          />
        ) : (
          <ChoiceButtons
            label={`Accept or reject ${p.title}`}
            value={decision}
            onChoose={(v) => onDecide(p.id, v)}
            options={[
              { value: 'accept', label: 'Accept', tone: 'good' },
              { value: 'reject', label: 'Reject' },
            ]}
          />
        )}
      </div>
    </li>
  );
}

export function ClientReply({
  hasRequest,
  replyText,
  onReplyChange,
  sampleReply,
  onUseSampleReply,
  match,
  decisions,
  onDecide,
  onAcceptAllVerified,
  onRejectAll,
  label,
  onLabelChange,
  onApply,
  applying,
  duplicateOf,
  nextVersionNumber,
  requestEdited,
  onStartNewHistory,
  onRestoreOriginalRequest,
  confirmNewHistory,
  storageStatus,
  aiAvailable,
  aiEnabled,
  aiLoading,
  aiError,
  onRunReplyAi,
  importTitle = '',
  pendingImport = null,
  onUsePendingImport,
  onDiscardPendingImport,
}) {
  const len = replyText.length;
  const tooLong = len > MAX_REPLY_CHARS;
  const disabled = !hasRequest || requestEdited;
  const updates = match?.updates || [];
  const changes = match?.changes || [];
  const newScope = match?.newScope || [];
  const unverified = match?.unverified || [];
  const acceptedScope = newScope.filter((p) => decisions[p.id] === 'accept').length;
  const acceptedCount =
    updates.filter((p) => decisions[p.id] === 'accept').length +
    acceptedScope +
    changes.filter((p) => decisions[p.id] === 'reply').length;
  const undecidedChanges = changes.filter((p) => !decisions[p.id]).length;
  const canApply = match?.status === 'ok' && acceptedCount > 0 && !duplicateOf && !applying && !disabled;

  return (
    <section aria-labelledby="client-reply-heading" className={card}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 id="client-reply-heading" className="text-base font-semibold text-slate-900 dark:text-white">
            7. Paste the client&apos;s reply
          </h2>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            Send the questions from step 6, then paste the answer here. Only what the client actually wrote, with an exact
            quote from the reply, can update the brief — and only after you accept it.
          </p>
        </div>
        {sampleReply && !disabled && (
          <button type="button" className={primary} onClick={onUseSampleReply}>
            Use sample client reply
          </button>
        )}
      </div>

      {pendingImport && (
        <div role="status" data-testid="pending-import" className="mt-3 rounded-lg border border-blue-300 bg-blue-50 p-3 text-sm text-blue-900 dark:border-blue-800 dark:bg-blue-950/40 dark:text-blue-100">
          <p className="font-semibold">Answers from &quot;{pendingImport.title || 'your questionnaire'}&quot; are ready to import.</p>
          <p className="mt-1 text-xs">
            The request they belong to is not in this browser. Paste the original request in step 1 (or open the owner link in
            the browser where you created the questionnaire), then import.
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" className={primary} onClick={onUsePendingImport} disabled={!hasRequest || requestEdited}>
              Import answers into step 7
            </button>
            <button type="button" className={btn} onClick={onDiscardPendingImport}>
              Discard
            </button>
          </div>
        </div>
      )}

      {!hasRequest && (
        <p className="mt-3 rounded-lg border border-dashed border-slate-300 p-3 text-center text-xs text-slate-500 dark:border-slate-700 dark:text-slate-400">
          Paste a request in step 1 (or try a sample) first. The reply step works on the questions it produces.
        </p>
      )}

      {requestEdited && (
        <div role="alert" className="mt-3 rounded-lg border border-orange-300 bg-orange-50 p-3 text-sm text-orange-900 dark:border-orange-800 dark:bg-orange-950/40 dark:text-orange-100">
          <p className="font-semibold">The request in step 1 was changed after replies were applied.</p>
          <p className="mt-1 text-xs">
            The saved versions belong to the earlier request, so replies are paused. Go back to that request, or start a new
            version history for the edited one (the old history in this browser is removed).
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" className={btn} onClick={onRestoreOriginalRequest}>
              Go back to the original request
            </button>
            <button type="button" className={btn} onClick={onStartNewHistory}>
              {confirmNewHistory ? 'Click again to confirm: start new history' : 'Start a new history for this request'}
            </button>
          </div>
        </div>
      )}

      {hasRequest && (
        <>
          <label htmlFor="client-reply-input" className="mt-3 block text-xs font-medium text-slate-700 dark:text-slate-300">
            Client&apos;s reply
          </label>
          <textarea
            id="client-reply-input"
            value={replyText}
            onChange={(e) => onReplyChange(e.target.value)}
            disabled={disabled}
            rows={6}
            placeholder="Paste the client's reply email or chat message here…"
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white p-3 text-sm text-slate-900 shadow-inner focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/30 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          />
          {importTitle && (
            <p data-testid="import-note" className="mt-1 rounded-md bg-blue-50 px-2 py-1 text-[11px] text-blue-900 dark:bg-blue-950/40 dark:text-blue-100">
              Imported from the questionnaire &quot;{importTitle}&quot;. Only the client&apos;s own answers can be quoted (not the
              labels BriefReady added). Clear the box to paste a different reply.
            </p>
          )}
          <div className="mt-1 flex flex-wrap justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
            <span className={tooLong ? 'font-semibold text-rose-700 dark:text-rose-300' : ''}>
              {len.toLocaleString()} / {MAX_REPLY_CHARS.toLocaleString()} characters
            </span>
            <span>
              Kept only in this browser{storageStatus?.backend ? ` (${storageStatus.backend})` : ''}; never sent to the server
              unless you use AI below.
            </span>
          </div>
          {storageStatus?.error && (
            <p role="status" className="mt-2 rounded-md bg-amber-50 p-2 text-xs text-amber-900 dark:bg-amber-950/40 dark:text-amber-100">
              {storageStatus.error === 'full'
                ? 'Browser storage is full, so versions are not being saved. Everything still works until you close this tab.'
                : 'Browser storage is unavailable, so versions are not being saved. Everything still works until you close this tab.'}
            </p>
          )}

          {aiAvailable && aiEnabled && replyText.trim() && !tooLong && (
            <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
              <button type="button" className={btn} onClick={onRunReplyAi} disabled={aiLoading || disabled}>
                {aiLoading ? 'Asking AI…' : 'Ask AI for more matches'}
              </button>
              <span className="text-slate-500 dark:text-slate-400">Sends the reply to the AI provider; every AI quote is checked against the reply.</span>
              {aiError && <span className="text-rose-700 dark:text-rose-300">{aiError}</span>}
            </div>
          )}

          <div className="mt-4" aria-live="polite">
            {match?.status === 'empty' && (
              <p className="rounded-lg border border-dashed border-slate-300 p-3 text-center text-xs text-slate-500 dark:border-slate-700 dark:text-slate-400">
                No reply yet. Paste the client&apos;s answer above{sampleReply ? ', or use the sample reply' : ''}.
              </p>
            )}
            {match?.status === 'too-long' && (
              <p role="alert" className="rounded-lg border border-rose-300 bg-rose-50 p-3 text-xs text-rose-900 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-100">
                This reply is {len.toLocaleString()} characters, over the {MAX_REPLY_CHARS.toLocaleString()}-character limit.
                Paste only the client&apos;s answer (without the quoted earlier emails) and try again.
              </p>
            )}
            {match?.status === 'ok' && match.nothingMatched && (
              <p className="rounded-lg border border-slate-300 bg-slate-50 p-3 text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
                Nothing in this reply answers an open question, changes a confirmed detail or adds scope. The brief stays as it
                is. {unverified.length > 0 ? 'Some proposals could not be verified (see below).' : ''}
              </p>
            )}
            {duplicateOf && (
              <p role="status" className="mb-3 rounded-lg border border-slate-300 bg-slate-50 p-3 text-xs text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200">
                This exact reply was already applied as version {duplicateOf}. Nothing new to apply.
              </p>
            )}

            {match?.status === 'ok' && !match.nothingMatched && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center gap-2">
                  <button type="button" className={btn} onClick={onAcceptAllVerified} disabled={!updates.length || disabled}>
                    Accept all verified answers
                  </button>
                  <button type="button" className={btn} onClick={onRejectAll} disabled={disabled}>
                    Reject all
                  </button>
                  <span className="text-xs text-slate-600 dark:text-slate-300">
                    {acceptedCount} accepted · changes and new scope are decided one by one
                  </span>
                </div>

                {updates.length > 0 && (
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Answers found ({updates.length})</h3>
                    <ul className="mt-2 space-y-2">
                      {updates.map((p) => (
                        <ProposalRow key={p.id} p={p} kind="update" decision={decisions[p.id]} onDecide={onDecide} />
                      ))}
                    </ul>
                  </div>
                )}

                {changes.length > 0 && (
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                      Changed — you choose ({changes.length}
                      {undecidedChanges ? `, ${undecidedChanges} undecided` : ''})
                    </h3>
                    <p className="text-xs text-slate-600 dark:text-slate-300">
                      The reply conflicts with something already confirmed. Undecided changes keep the original.
                    </p>
                    <ul className="mt-2 space-y-2">
                      {changes.map((p) => (
                        <ProposalRow key={p.id} p={p} kind="change" decision={decisions[p.id]} onDecide={onDecide} />
                      ))}
                    </ul>
                  </div>
                )}

                {newScope.length > 0 && (
                  <div>
                    <h3 className="text-sm font-semibold text-fuchsia-900 dark:text-fuchsia-200">
                      New scope ({newScope.length} found, {acceptedScope} accepted)
                    </h3>
                    <p className="text-xs text-slate-600 dark:text-slate-300">
                      Not in the original request. Accept only what you agree to add (it may affect price and timeline).
                    </p>
                    <ul className="mt-2 space-y-2">
                      {newScope.map((p) => (
                        <ProposalRow key={p.id} p={p} kind="newScope" decision={decisions[p.id]} onDecide={onDecide} />
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}

            {unverified.length > 0 && (
              <div className="mt-4">
                <h3 className="text-sm font-semibold text-rose-900 dark:text-rose-200">Could not be verified ({unverified.length})</h3>
                <p className="text-xs text-slate-600 dark:text-slate-300">These quotes are not in the reply text, so they are never applied.</p>
                <ul className="mt-2 space-y-1 text-xs">
                  {unverified.map((u) => (
                    <li key={u.id} className="rounded border border-rose-200 p-2 dark:border-rose-900">
                      <span className="font-semibold">{u.title}</span>: <q>{u.quote || '(no quote)'}</q> — {u.reason}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {match?.status === 'ok' && !match.nothingMatched && (
              <div className="mt-4 flex flex-wrap items-end gap-2 border-t border-slate-200 pt-4 dark:border-slate-800">
                <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Version label
                  <input
                    type="text"
                    value={label}
                    maxLength={60}
                    onChange={(e) => onLabelChange(e.target.value)}
                    placeholder={`Client reply ${nextVersionNumber - 1}`}
                    className="mt-1 block w-56 rounded-md border border-slate-300 bg-white px-2 py-1 text-sm dark:border-slate-700 dark:bg-slate-950"
                  />
                </label>
                <button type="button" className={primary} onClick={onApply} disabled={!canApply}>
                  {applying ? 'Creating…' : `Apply ${acceptedCount} accepted → create version ${nextVersionNumber}`}
                </button>
              </div>
            )}
          </div>
        </>
      )}
    </section>
  );
}
