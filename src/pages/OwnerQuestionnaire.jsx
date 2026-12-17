import React, { useCallback, useEffect, useRef, useState } from 'react';
import { deleteQuestionnaire, getOwnerQuestionnaire, reopenQuestionnaire, revokeQuestionnaire } from '../api/client.js';
import { buildQuestionnaireReply, IMPORT_HANDOFF_KEY } from '../engine/questionnaireReply.js';
import { usePrivatePage } from './privatePage.js';
import { retentionSentence } from '../engine/questionnaireLimits.js';
import { retryWhileWaking } from '../api/wake.js';

const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;
const btn =
  'rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800';
const primary = 'rounded-lg bg-blue-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50';
const danger = 'rounded-lg bg-rose-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-rose-700 disabled:opacity-50';

const STATUS = {
  waiting: ['Waiting for answers', 'border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-100'],
  answered: ['Answered', 'border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-100'],
  expired: ['Expired', 'border-slate-300 bg-slate-100 text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'],
  revoked: ['Revoked', 'border-rose-300 bg-rose-50 text-rose-900 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-100'],
};

const when = (iso) => (iso ? new Date(iso).toLocaleString() : '—');

export default function OwnerQuestionnaire({ token }) {
  usePrivatePage('Questionnaire owner view');
  const [state, setState] = useState(TOKEN_RE.test(token) ? 'loading' : 'notfound');
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(null); // 'revoke' | 'delete'
  const [notice, setNotice] = useState('');
  const [fallbackText, setFallbackText] = useState('');
  const busyRef = useRef(false);

  const load = useCallback(async () => {
    if (!TOKEN_RE.test(token)) return;
    const res = await retryWhileWaking(() => getOwnerQuestionnaire(token), { onWaking: () => setState('waking') });
    if (res.ok) {
      setData(res.data);
      setState('ready');
    } else {
      setState(res.status === 404 ? 'notfound' : 'server-down');
    }
  }, [token]);

  useEffect(() => {
    load();
  }, [load]);

  const act = async (fn, okNotice) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setNotice('');
    const res = await fn(token);
    busyRef.current = false;
    setBusy(false);
    setConfirm(null);
    if (!res.ok) {
      setNotice(res.status === 404 ? 'This questionnaire no longer exists.' : res.error || 'That did not work. Please try again.');
      if (res.status === 404) setState('notfound');
      return false;
    }
    setNotice(okNotice);
    return true;
  };

  const importAnswers = () => {
    const reply = buildQuestionnaireReply(data.questions, data.answers || []);
    if (!reply.text) return;
    const handoff = { v: 1, title: data.title, text: reply.text, sourceTexts: reply.sourceTexts, at: new Date().toISOString() };
    try {
      window.localStorage.setItem(IMPORT_HANDOFF_KEY, JSON.stringify(handoff));
      window.location.assign('/');
    } catch {
      // Storage blocked: show the reply so it can be pasted into step 7 by hand.
      setFallbackText(reply.text);
    }
  };

  if (state === 'loading' || state === 'waking') {
    return (
      <Frame>
        <p role="status" data-testid={`owner-state-${state}`} className="text-sm text-slate-700 dark:text-slate-300">
          {state === 'waking' ? 'Waking up the server… this can take up to a minute.' : 'Loading…'}
        </p>
      </Frame>
    );
  }
  if (state === 'deleted' || state === 'notfound' || state === 'server-down') {
    const text = {
      deleted: ['Questionnaire deleted', 'The questionnaire and its answers were deleted. The client link no longer works.'],
      notfound: ['Not found', 'This owner link is not valid, or the questionnaire was deleted or removed after it expired.'],
      'server-down': ['We could not reach the server', 'Please try again in a moment.'],
    }[state];
    return (
      <Frame>
        <section role={state === 'deleted' ? 'status' : 'alert'} data-testid={`owner-state-${state}`} className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
          <h1 className="text-lg font-semibold">{text[0]}</h1>
          <p className="mt-2 text-sm text-slate-700 dark:text-slate-300">{text[1]}</p>
          <div className="mt-4 flex gap-2">
            {state === 'server-down' && <button type="button" className={primary} onClick={load}>Try again</button>}
            <a href="/" className={btn}>Back to BriefReady</a>
          </div>
        </section>
      </Frame>
    );
  }

  const [statusLabel, statusClass] = STATUS[data.status] || STATUS.waiting;
  const answersById = new Map((data.answers || []).map((a) => [a.id, a.answer]));
  const answeredCount = (data.answers || []).filter((a) => a.answer).length;

  return (
    <Frame>
      <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:p-6">
        <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">Owner view · keep this link private</p>
        <div className="mt-1 flex flex-wrap items-center gap-2">
          <h1 className="text-xl font-semibold">{data.title}</h1>
          <span data-testid="owner-status" className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${statusClass}`}>{statusLabel}</span>
        </div>
        <dl className="mt-3 grid gap-x-6 gap-y-1 text-xs text-slate-600 dark:text-slate-400 sm:grid-cols-2">
          <div><dt className="inline font-medium">Created: </dt><dd className="inline">{when(data.createdAt)}</dd></div>
          <div><dt className="inline font-medium">Client link expires: </dt><dd className="inline">{when(data.expiresAt)}</dd></div>
          <div><dt className="inline font-medium">Answered: </dt><dd className="inline" data-testid="owner-answered-at">{data.submittedAt ? when(data.submittedAt) : 'not yet'}</dd></div>
          {data.revokedAt && <div><dt className="inline font-medium">Revoked: </dt><dd className="inline">{when(data.revokedAt)}</dd></div>}
        </dl>
        <p className="mt-2 text-xs text-slate-700 dark:text-slate-300" data-testid="owner-retention">
          {data.status === 'expired' ? 'The client can no longer answer. ' : ''}
          {retentionSentence({ expiresAt: data.expiresAt, retentionDays: data.retentionDays })}
        </p>

        <div className="mt-4 flex flex-wrap gap-2">
          <button type="button" className={btn} onClick={() => { setNotice(''); load(); }} disabled={busy}>Refresh</button>
          <button type="button" className={primary} onClick={importAnswers} disabled={busy || !answeredCount}>
            Import answers into the reply loop (step 7)
          </button>
          {data.status === 'answered' && (
            <button type="button" className={btn} disabled={busy} onClick={async () => (await act(reopenQuestionnaire, 'Reopened: the client can send answers again.')) && load()}>
              Reopen for new answers
            </button>
          )}
          {(data.status === 'waiting' || data.status === 'answered') &&
            (confirm === 'revoke' ? (
              <span className="flex items-center gap-1.5">
                <span className="text-xs">Close the client link for good?</span>
                <button type="button" className={danger} disabled={busy} onClick={async () => (await act(revokeQuestionnaire, 'Revoked: the client link no longer works.')) && load()}>Yes, revoke</button>
                <button type="button" className={btn} onClick={() => setConfirm(null)}>Cancel</button>
              </span>
            ) : (
              <button type="button" className={btn} disabled={busy} onClick={() => setConfirm('revoke')}>Revoke client link</button>
            ))}
          {confirm === 'delete' ? (
            <span className="flex items-center gap-1.5">
              <span className="text-xs">Delete the questionnaire and its answers? This cannot be undone.</span>
              <button type="button" className={danger} disabled={busy} onClick={async () => (await act(deleteQuestionnaire, '')) && setState('deleted')}>Yes, delete</button>
              <button type="button" className={btn} onClick={() => setConfirm(null)}>Cancel</button>
            </span>
          ) : (
            <button type="button" className={btn} disabled={busy} onClick={() => setConfirm('delete')}>Delete</button>
          )}
        </div>
        {notice && <p role="status" className="mt-2 text-sm text-slate-700 dark:text-slate-300">{notice}</p>}
        {answeredCount > 0 && (
          <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
            Import opens BriefReady in this browser and puts the answers into step 7, where each one is checked against the
            client&apos;s own words and nothing changes until you accept it. Open it in the browser where you created the questionnaire.
          </p>
        )}
        {fallbackText && (
          <div className="mt-3">
            <p className="text-xs">This browser blocks storage, so copy this text and paste it into step 7:</p>
            <textarea readOnly value={fallbackText} rows={5} className="mt-1 w-full rounded border p-2 font-mono text-xs dark:bg-slate-950" />
          </div>
        )}

        {data.note && <p className="mt-4 whitespace-pre-wrap rounded-lg bg-slate-50 p-3 text-sm dark:bg-slate-950">Your note: {data.note}</p>}

        <h2 className="mt-5 text-sm font-semibold">Answers {data.answers ? `(${answeredCount} of ${data.questions.length})` : ''}</h2>
        {!data.answers && <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">No answers yet. Use Refresh to check again.</p>}
        <ol className="mt-2 space-y-3" data-testid="owner-answers">
          {data.questions.map((q, i) => {
            const a = answersById.get(q.id);
            return (
              <li key={q.id} className="rounded-lg border border-slate-200 p-3 dark:border-slate-800">
                <p className="text-sm font-medium"><span className="mr-1 text-slate-500 dark:text-slate-400">{i + 1}.</span>{q.text}</p>
                {data.answers && (a ? <p className="mt-1 whitespace-pre-wrap text-sm text-slate-800 dark:text-slate-200">{a}</p> : <p className="mt-1 text-sm italic text-slate-500 dark:text-slate-400">Skipped</p>)}
              </li>
            );
          })}
        </ol>
      </section>
    </Frame>
  );
}

function Frame({ children }) {
  return (
    <main className="min-h-screen bg-slate-50 px-4 py-6 text-slate-900 dark:bg-slate-950 dark:text-slate-100 sm:py-10">
      <div className="mx-auto w-full max-w-3xl">{children}</div>
    </main>
  );
}
