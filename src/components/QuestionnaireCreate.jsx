import React, { useRef, useState } from 'react';
import { createQuestionnaire } from '../api/client.js';
import { DEFAULT_QUESTIONNAIRE_TITLE, QUESTIONNAIRE_LIMITS as LIMITS, retentionSentence } from '../engine/questionnaireLimits.js';

const btn =
  'rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800';
const primary =
  'rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50';
const field =
  'w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 focus:border-blue-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100';

let draftCounter = 0;
const toDraft = (questions) =>
  questions.slice(0, LIMITS.questionsMax).map((q) => ({ key: `d${(draftCounter += 1)}`, text: q.question || '', decisionKey: q.decisionKey || null }));

function LinkRow({ label, url, explanation, hint, onCopy, testId, openLabel }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-950">
      <p className="text-xs font-semibold text-slate-900 dark:text-white">{label}</p>
      <p className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-400">{explanation}</p>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <input readOnly value={url} data-testid={testId} aria-label={label} onFocus={(e) => e.target.select()} className={`${field} flex-1 font-mono`} />
        <button type="button" className={primary} onClick={() => onCopy(url, label)}>
          Copy
        </button>
        {openLabel && (
          <a href={url} target="_blank" rel="noopener noreferrer" className={btn}>
            {openLabel}
          </a>
        )}
      </div>
      {hint && <p className="mt-1.5 text-[11px] font-medium text-blue-800 dark:text-blue-300">{hint}</p>}
    </div>
  );
}

/**
 * Step 6 add-on: create a private questionnaire link from the open questions.
 * The client and owner links are shown once; the server keeps only hashes of them.
 */
export function QuestionnaireCreate({ questions, available, unavailableReason, onBeforeCreate, onCopy }) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState([]);
  const [title, setTitle] = useState(DEFAULT_QUESTIONNAIRE_TITLE);
  const [note, setNote] = useState('');
  const [expiry, setExpiry] = useState(LIMITS.defaultExpiryDays);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);
  const [confirmHide, setConfirmHide] = useState(false);
  const busyRef = useRef(false);

  const start = () => {
    setDraft(toDraft(questions));
    setError('');
    setOpen(true);
  };

  const filled = draft.filter((d) => d.text.trim());
  const tooLong = draft.some((d) => d.text.length > LIMITS.questionMax);
  const canCreate = available && filled.length > 0 && title.trim() && !tooLong && !creating;

  const create = async () => {
    if (busyRef.current || !canCreate) return;
    busyRef.current = true;
    setCreating(true);
    setError('');
    try {
      onBeforeCreate?.();
      const res = await createQuestionnaire({
        title: title.trim(),
        note: note.trim() || null,
        questions: filled.map((d) => ({ text: d.text.trim(), decisionKey: d.decisionKey })),
        expiresInDays: expiry,
      });
      if (!res.ok) {
        setError(res.error || 'Could not create the questionnaire.');
        return;
      }
      const origin = window.location.origin;
      setResult({
        clientUrl: `${origin}${res.data.clientPath}`,
        ownerUrl: `${origin}${res.data.ownerPath}`,
        expiresAt: res.data.expiresAt,
        count: res.data.questionCount,
      });
      setOpen(false);
    } finally {
      setCreating(false);
      busyRef.current = false;
    }
  };

  if (result) {
    return (
      <div className="mt-4 rounded-lg border border-emerald-300 bg-emerald-50/60 p-4 dark:border-emerald-800 dark:bg-emerald-950/30" data-testid="questionnaire-links">
        <p className="text-sm font-semibold text-emerald-900 dark:text-emerald-100">
          Questionnaire created ({result.count} question{result.count === 1 ? '' : 's'}, link expires {new Date(result.expiresAt).toLocaleString()})
        </p>
        <p className="mt-1 text-xs text-emerald-900 dark:text-emerald-100" data-testid="questionnaire-links-retention">
          {retentionSentence({ expiresAt: result.expiresAt })}
        </p>
        <p className="mt-1 text-xs font-medium text-rose-800 dark:text-rose-200">
          These links are shown only once. BriefReady stores only a fingerprint of them, so copy the owner link somewhere safe now.
        </p>
        <div className="mt-3 space-y-2">
          <LinkRow
            label="Client link"
            testId="questionnaire-client-link"
            url={result.clientUrl}
            explanation="Send this to your client. They can answer once on any device, with no login. It shows only the title, your note and the questions."
            hint="Testing alone? Open this in a private window to answer as the client."
            onCopy={onCopy}
          />
          <LinkRow
            label="Owner link (keep private)"
            testId="questionnaire-owner-link"
            url={result.ownerUrl}
            explanation="Only for you: see whether the client answered, import the answers into step 7, reopen, revoke or delete the questionnaire."
            openLabel="Open owner view"
            onCopy={onCopy}
          />
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {confirmHide ? (
            <>
              <span className="text-xs text-slate-700 dark:text-slate-300">Copied the owner link? It cannot be shown again.</span>
              <button type="button" className={btn} onClick={() => { setResult(null); setConfirmHide(false); }}>
                Yes, hide the links
              </button>
              <button type="button" className={btn} onClick={() => setConfirmHide(false)}>
                Keep showing
              </button>
            </>
          ) : (
            <button type="button" className={btn} onClick={() => setConfirmHide(true)}>
              Done
            </button>
          )}
        </div>
      </div>
    );
  }

  if (!open) {
    return (
      <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-200 pt-4 dark:border-slate-800">
        <button type="button" className={primary} onClick={start} disabled={!available || questions.length === 0}>
          Create client questionnaire
        </button>
        <span className="text-xs text-slate-600 dark:text-slate-400" data-testid="questionnaire-availability">
          {!available
            ? `Unavailable: ${unavailableReason}. Everything else works; copy the questions instead.`
            : questions.length === 0
              ? 'No open questions to send.'
              : 'A private link where your client answers these questions without logging in. Answers come back into step 7.'}
        </span>
      </div>
    );
  }

  return (
    <div className="mt-4 rounded-lg border border-blue-200 bg-blue-50/40 p-4 dark:border-blue-900 dark:bg-blue-950/20" role="group" aria-label="Create client questionnaire">
      <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Create client questionnaire</h3>
      <p className="text-xs text-slate-600 dark:text-slate-400">
        Edit the questions your client will see. They will see only the title, the note and these questions — nothing else from the request.
      </p>

      <label className="mt-3 block text-xs font-medium text-slate-700 dark:text-slate-300">
        Title
        <input type="text" value={title} maxLength={LIMITS.titleMax} onChange={(e) => setTitle(e.target.value)} className={`${field} mt-1`} />
      </label>
      <label className="mt-2 block text-xs font-medium text-slate-700 dark:text-slate-300">
        Note to the client (optional)
        <textarea value={note} maxLength={LIMITS.noteMax} rows={2} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Thanks! These answers help us give you an exact quote." className={`${field} mt-1`} />
        <span className="text-[11px] font-normal text-slate-500">{note.length} / {LIMITS.noteMax}</span>
      </label>

      <ol className="mt-3 space-y-2" aria-label="Questionnaire questions">
        {draft.map((d, i) => (
          <li key={d.key} className="flex items-start gap-2">
            <span className="mt-1.5 text-xs font-bold text-slate-500">{i + 1}.</span>
            <div className="flex-1">
              <textarea
                value={d.text}
                rows={2}
                maxLength={LIMITS.questionMax}
                aria-label={`Questionnaire question ${i + 1}`}
                onChange={(e) => setDraft((prev) => prev.map((x) => (x.key === d.key ? { ...x, text: e.target.value } : x)))}
                className={field}
              />
              <span className="text-[11px] text-slate-500">{d.text.length} / {LIMITS.questionMax}</span>
            </div>
            <button type="button" aria-label={`Remove questionnaire question ${i + 1}`} className="mt-1 rounded px-2 py-1 text-xs text-rose-600 hover:bg-rose-50 dark:text-rose-400" onClick={() => setDraft((prev) => prev.filter((x) => x.key !== d.key))}>
              ✕
            </button>
          </li>
        ))}
      </ol>
      <button
        type="button"
        className={`${btn} mt-2`}
        disabled={draft.length >= LIMITS.questionsMax}
        onClick={() => setDraft((prev) => [...prev, { key: `d${(draftCounter += 1)}`, text: '', decisionKey: null }])}
      >
        Add a question
      </button>

      <div className="mt-3 flex flex-wrap items-end gap-3">
        <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
          Link expires after
          <select value={expiry} onChange={(e) => setExpiry(Number(e.target.value))} className={`${field} mt-1 w-32`} aria-label="Link expires after">
            {LIMITS.expiryDays.map((d) => (
              <option key={d} value={d}>
                {d} day{d === 1 ? '' : 's'}
              </option>
            ))}
          </select>
        </label>
        <button type="button" className={primary} onClick={create} disabled={!canCreate}>
          {creating ? 'Creating…' : `Create link for ${filled.length} question${filled.length === 1 ? '' : 's'}`}
        </button>
        <button type="button" className={btn} onClick={() => setOpen(false)} disabled={creating}>
          Cancel
        </button>
      </div>
      {error && (
        <p role="alert" className="mt-2 text-xs text-rose-700 dark:text-rose-300">
          {error}
        </p>
      )}
      <p className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
        <span data-testid="questionnaire-retention" className="font-medium text-slate-700 dark:text-slate-300">
          {retentionSentence({ expiryDays: expiry })}
        </span>{' '}
        You can delete it at any time from the owner link. Your request text is not sent.
      </p>
    </div>
  );
}
