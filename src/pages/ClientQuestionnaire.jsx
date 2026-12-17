import React, { useCallback, useEffect, useRef, useState } from 'react';
import { getClientQuestionnaire, submitQuestionnaireAnswers } from '../api/client.js';
import { QUESTIONNAIRE_LIMITS, retentionSentence } from '../engine/questionnaireLimits.js';
import { usePrivatePage } from './privatePage.js';
import { retryWhileWaking } from '../api/wake.js';

const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;

const STATES = {
  notfound: {
    title: 'This link is not valid',
    body: 'The questionnaire could not be found. Check that you copied the whole link, or ask the sender for a new one. It may also have been deleted.',
  },
  expired: { title: 'This questionnaire has expired', body: 'The link is no longer open for answers. Please ask the sender for a new link.' },
  revoked: { title: 'This questionnaire was closed', body: 'The sender closed this questionnaire, so it no longer accepts answers.' },
  submitted: { title: 'Answers already sent', body: 'Answers for this questionnaire were already sent. If you need to change them, ask the sender to reopen it.' },
  thanks: { title: 'Thank you — your answers were sent', body: 'The sender can now see them. You can close this page.' },
};

const stateFromError = (res) => {
  if (res.status === 404) return 'notfound';
  if (res.code === 'EXPIRED') return 'expired';
  if (res.code === 'REVOKED') return 'revoked';
  if (res.code === 'ALREADY_SUBMITTED') return 'submitted';
  return null;
};

function Shell({ children }) {
  return (
    <main className="min-h-screen bg-slate-50 px-4 py-6 text-slate-900 dark:bg-slate-950 dark:text-slate-100 sm:py-10">
      <div className="mx-auto w-full max-w-2xl">{children}</div>
    </main>
  );
}

function Message({ state, onRetry }) {
  const isThanks = state === 'thanks';
  const msg = STATES[state] || {
    title: 'We could not reach the server',
    body: 'This may be a short outage or a connection problem. Please try again in a moment.',
  };
  return (
    <Shell>
      <section
        role={isThanks ? 'status' : 'alert'}
        data-testid={`questionnaire-state-${state}`}
        className={`rounded-xl border p-6 shadow-sm ${isThanks ? 'border-emerald-300 bg-emerald-50 dark:border-emerald-800 dark:bg-emerald-950/40' : 'border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900'}`}
      >
        <h1 className="text-lg font-semibold">{msg.title}</h1>
        <p className="mt-2 text-sm text-slate-700 dark:text-slate-300">{msg.body}</p>
        {onRetry && (
          <button type="button" onClick={onRetry} className="mt-4 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700">
            Try again
          </button>
        )}
      </section>
    </Shell>
  );
}

/**
 * Unsent answers survive a refresh in this tab only (sessionStorage: gone when the tab closes, never
 * sent anywhere). Only answers to this questionnaire's own question ids are restored.
 */
const DRAFT_PREFIX = 'briefready.qnDraft.v1:';
function readDraft(token, questions) {
  try {
    const d = JSON.parse(window.sessionStorage.getItem(DRAFT_PREFIX + token) || 'null');
    if (!d || typeof d !== 'object') return null;
    const ids = new Set(questions.map((q) => q.id));
    const pick = (o, ok) => Object.fromEntries(Object.entries(o && typeof o === 'object' ? o : {}).filter(([k, v]) => ids.has(k) && ok(v)));
    return { answers: pick(d.answers, (v) => typeof v === 'string' && v.length <= 20000), skipped: pick(d.skipped, (v) => v === true) };
  } catch {
    return null;
  }
}
function writeDraft(token, answers, skipped) {
  try {
    const any = Object.values(answers).some((v) => v && v.trim()) || Object.values(skipped).some(Boolean);
    if (any) window.sessionStorage.setItem(DRAFT_PREFIX + token, JSON.stringify({ answers, skipped }));
    else window.sessionStorage.removeItem(DRAFT_PREFIX + token);
  } catch {
    // storage blocked or full: the draft is simply not kept
  }
}
function clearDraft(token) {
  try {
    window.sessionStorage.removeItem(DRAFT_PREFIX + token);
  } catch {
    // ignore
  }
}

export default function ClientQuestionnaire({ token }) {
  usePrivatePage('Questions about your project');
  const [state, setState] = useState(TOKEN_RE.test(token) ? 'loading' : 'notfound');
  const [data, setData] = useState(null);
  const [answers, setAnswers] = useState({});
  const [skipped, setSkipped] = useState({});
  const [website, setWebsite] = useState('');
  const [sending, setSending] = useState(false);
  const [formError, setFormError] = useState('');
  const sendingRef = useRef(false);

  const load = useCallback(async () => {
    if (!TOKEN_RE.test(token)) return;
    setState('loading');
    const res = await retryWhileWaking(() => getClientQuestionnaire(token), { onWaking: () => setState('waking') });
    if (res.ok) {
      setData(res.data);
      setState('ready');
      return;
    }
    setState(stateFromError(res) || 'server-down');
  }, [token]);

  useEffect(() => {
    load();
  }, [load]);

  // Restore unsent answers once the questions are known; keep them while the client types.
  const draftReadyRef = useRef(false);
  useEffect(() => {
    if (state !== 'ready' || !data || draftReadyRef.current) return;
    draftReadyRef.current = true;
    const d = readDraft(token, data.questions);
    if (d) {
      setAnswers((prev) => ({ ...d.answers, ...prev }));
      setSkipped((prev) => ({ ...d.skipped, ...prev }));
    }
  }, [state, data, token]);
  // Last-chance write when the tab is hidden or closed (the effect below runs after paint).
  const latestRef = useRef(null);
  latestRef.current = { state, answers, skipped };
  useEffect(() => {
    const flush = () => {
      const l = latestRef.current;
      if (l.state === 'ready' && draftReadyRef.current) writeDraft(token, l.answers, l.skipped);
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flush();
    };
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [token]);
  useEffect(() => {
    if (state === 'ready' && draftReadyRef.current) writeDraft(token, answers, skipped);
    else if (!['ready', 'loading', 'waking', 'server-down'].includes(state)) clearDraft(token); // sent, closed or gone
  }, [state, answers, skipped, token]);

  if (state === 'loading' || state === 'waking') {
    return (
      <Shell>
        <p role="status" data-testid={`questionnaire-state-${state}`} className="text-sm text-slate-700 dark:text-slate-300">
          {state === 'waking'
            ? 'Waking up the server… this can take up to a minute. The questions will appear by themselves.'
            : 'Loading questions…'}
        </p>
      </Shell>
    );
  }
  if (state !== 'ready') return <Message state={state} onRetry={state === 'server-down' ? load : null} />;

  const max = data.limits?.answerMax || QUESTIONNAIRE_LIMITS.answerMax;
  const answerFor = (id) => (skipped[id] ? '' : answers[id] || '');
  const answeredCount = data.questions.filter((q) => answerFor(q.id).trim()).length;
  const anyTooLong = data.questions.some((q) => answerFor(q.id).length > max);

  const submit = async (e) => {
    e.preventDefault();
    if (sendingRef.current) return;
    if (!answeredCount) {
      setFormError('Please answer at least one question (you can skip the others).');
      return;
    }
    if (anyTooLong) {
      setFormError(`Each answer can be at most ${max.toLocaleString()} characters.`);
      return;
    }
    sendingRef.current = true;
    setSending(true);
    setFormError('');
    const res = await submitQuestionnaireAnswers(token, {
      answers: data.questions.map((q) => ({ id: q.id, answer: answerFor(q.id) })),
      website,
    });
    sendingRef.current = false;
    setSending(false);
    if (res.ok) {
      setState('thanks');
      return;
    }
    const s = stateFromError(res);
    if (s) {
      setState(s);
      return;
    }
    setFormError(
      res.status === 0 || res.status >= 500
        ? 'We could not reach the server. Your answers are still here — please try again in a moment.'
        : res.error || 'Your answers could not be sent. Please check them and try again.'
    );
  };

  return (
    <Shell>
      <form onSubmit={submit} noValidate className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:p-6">
        <h1 className="text-xl font-semibold">{data.title}</h1>
        {data.note && <p className="mt-2 whitespace-pre-wrap text-sm text-slate-700 dark:text-slate-300">{data.note}</p>}
        <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
          {data.questions.length} question{data.questions.length === 1 ? '' : 's'} · skip any you cannot answer yet · open until{' '}
          {new Date(data.expiresAt).toLocaleDateString()}
        </p>

        <ol className="mt-5 space-y-5">
          {data.questions.map((q, i) => {
            const id = `answer-${q.id}`;
            const value = answers[q.id] || '';
            const isSkipped = Boolean(skipped[q.id]);
            return (
              <li key={q.id}>
                <label htmlFor={id} className="block text-sm font-medium">
                  <span className="mr-1 text-slate-500 dark:text-slate-400">{i + 1}.</span>
                  <span className="whitespace-pre-wrap">{q.text}</span>
                </label>
                <textarea
                  id={id}
                  value={value}
                  disabled={isSkipped}
                  rows={3}
                  onChange={(e) => setAnswers((prev) => ({ ...prev, [q.id]: e.target.value }))}
                  aria-describedby={`${id}-count`}
                  className="mt-2 w-full rounded-lg border border-slate-300 bg-white p-3 text-base text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/30 disabled:bg-slate-100 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 sm:text-sm"
                />
                <div className="mt-1 flex items-center justify-between gap-2 text-xs">
                  <label className="flex items-center gap-1.5 text-slate-700 dark:text-slate-300">
                    <input
                      type="checkbox"
                      checked={isSkipped}
                      onChange={(e) => setSkipped((prev) => ({ ...prev, [q.id]: e.target.checked }))}
                      className="h-4 w-4"
                    />
                    Skip this question
                  </label>
                  <span id={`${id}-count`} className={value.length > max ? 'font-semibold text-rose-700 dark:text-rose-300' : 'text-slate-500 dark:text-slate-400'}>
                    {value.length.toLocaleString()} / {max.toLocaleString()}
                  </span>
                </div>
              </li>
            );
          })}
        </ol>

        {/* Honeypot: hidden from people and screen readers; bots that fill every field are ignored. */}
        <div aria-hidden="true" style={{ position: 'absolute', left: '-10000px', width: '1px', height: '1px', overflow: 'hidden' }}>
          <label htmlFor="qn-website">Leave this field empty</label>
          <input id="qn-website" name="website" type="text" tabIndex={-1} autoComplete="off" value={website} onChange={(e) => setWebsite(e.target.value)} />
        </div>

        {formError && (
          <p role="alert" className="mt-4 rounded-lg bg-rose-50 p-3 text-sm text-rose-900 dark:bg-rose-950/40 dark:text-rose-100">
            {formError}
          </p>
        )}

        <button
          type="submit"
          disabled={sending}
          className="mt-5 w-full rounded-lg bg-blue-600 px-4 py-3 text-base font-semibold text-white hover:bg-blue-700 disabled:cursor-wait disabled:opacity-60 sm:w-auto sm:text-sm"
        >
          {sending ? 'Sending…' : `Send ${answeredCount} answer${answeredCount === 1 ? '' : 's'}`}
        </button>

        <p className="mt-5 border-t border-slate-200 pt-3 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400" data-testid="questionnaire-privacy">
          Privacy: your answers go only to the person who sent you this link.{' '}
          {retentionSentence({ expiresAt: data.expiresAt, retentionDays: data.retentionDays ?? QUESTIONNAIRE_LIMITS.retentionDays, audience: 'client' })}{' '}
          They can delete them sooner. No account, no cookies, no tracking. Until you send them, your answers stay only in this browser tab, so a refresh does not lose them. You can send answers once.
        </p>
      </form>
    </Shell>
  );
}
