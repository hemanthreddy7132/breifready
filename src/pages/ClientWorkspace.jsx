import React, { useEffect, useMemo, useState } from 'react';
import {
  fetchClientWorkspace,
  submitClientApproval,
  submitClientWorkspaceAnswers,
} from '../api/cloudProjects.js';
import { buildBriefOutputs } from '../engine/briefBuilder.js';
import { applyManualEditsToOutputs } from '../engine/versions.js';

const APPROVAL_BADGE = {
  draft: { label: 'Draft in progress', cls: 'bg-slate-100 text-slate-800 dark:bg-slate-800 dark:text-slate-200' },
  pending_approval: { label: 'Awaiting your review', cls: 'bg-amber-100 text-amber-900 dark:bg-amber-950/70 dark:text-amber-200' },
  approved: { label: 'Approved', cls: 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950/70 dark:text-emerald-200' },
  clarification_requested: { label: 'Clarification requested', cls: 'bg-rose-100 text-rose-900 dark:bg-rose-950/70 dark:text-rose-200' },
};

const PROGRESS_BADGE = {
  on_track: 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-200',
  in_progress: 'bg-blue-100 text-blue-900 dark:bg-blue-950/60 dark:text-blue-200',
  needs_client: 'bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-200',
  completed: 'bg-emerald-600 text-white',
};

/**
 * Client Live Workspace (/workspace/:clientToken) — Features 4 & 6.
 * Dedicated, responsive client-facing page showing ONLY client-safe project details:
 * brief overview, confirmed requirements, deliverables checklist, freelancer progress
 * updates, open clarification questions (with answer submission), and brief approval.
 * Private freelancer notes and owner controls are never sent or displayed here.
 */
export default function ClientWorkspace({ token }) {
  const [workspace, setWorkspace] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Approval form state
  const [clientName, setClientName] = useState('');
  const [comment, setComment] = useState('');
  const [submittingApproval, setSubmittingApproval] = useState(false);
  const [approvalNotice, setApprovalNotice] = useState('');

  // Clarification answers form state
  const [answersMap, setAnswersMap] = useState({});
  const [submittingAnswers, setSubmittingAnswers] = useState(false);
  const [answersNotice, setAnswersNotice] = useState('');

  const load = async () => {
    setLoading(true);
    setError('');
    const res = await fetchClientWorkspace(token);
    if (!res.ok) {
      setError(res.error || 'This client workspace link is not valid or has expired.');
      setWorkspace(null);
    } else {
      setWorkspace(res.data.workspace);
    }
    setLoading(false);
  };

  useEffect(() => {
    load();
  }, [token]);

  const outputs = useMemo(() => {
    const snap = workspace?.latestSnapshot;
    if (!snap) return null;
    const raw = buildBriefOutputs(snap.items || [], snap.decisions || []);
    return applyManualEditsToOutputs(raw, snap.manualEdits);
  }, [workspace]);

  const handleApproval = async (decision) => {
    if (decision === 'clarification_requested' && !comment.trim()) {
      setApprovalNotice('Please add a brief note explaining what needs clarification.');
      return;
    }
    setSubmittingApproval(true);
    setApprovalNotice('');
    const res = await submitClientApproval(token, {
      decision,
      clientName: clientName.trim(),
      comment: comment.trim(),
    });
    setSubmittingApproval(false);
    if (!res.ok) {
      setApprovalNotice(res.error || 'Could not submit response.');
      return;
    }
    setWorkspace(res.data.workspace);
    setComment('');
    setApprovalNotice(
      decision === 'acknowledged'
        ? `Thank you — Version ${res.data.event.versionNumber} is now recorded as approved.`
        : 'Clarification request sent to your freelancer.'
    );
  };

  const handleSubmitAnswers = async (e) => {
    e.preventDefault();
    const qs = outputs?.questions || [];
    const payload = qs
      .map((q) => ({
        questionId: q.id,
        question: q.question,
        decisionKey: q.decisionKey || null,
        answer: (answersMap[q.id] || '').trim(),
      }))
      .filter((a) => a.answer);

    if (payload.length === 0) {
      setAnswersNotice('Type at least one answer before submitting.');
      return;
    }
    setSubmittingAnswers(true);
    setAnswersNotice('');
    const res = await submitClientWorkspaceAnswers(token, {
      answers: payload,
      clientName: clientName.trim(),
    });
    setSubmittingAnswers(false);
    if (!res.ok) {
      setAnswersNotice(res.error || 'Could not send answers.');
      return;
    }
    setWorkspace(res.data.workspace);
    setAnswersMap({});
    setAnswersNotice('Your answers have been sent to your freelancer.');
  };

  if (loading) {
    return (
      <main className="mx-auto max-w-3xl px-4 py-12 text-center text-sm text-slate-600 dark:text-slate-300">
        Loading client workspace…
      </main>
    );
  }

  if (error || !workspace) {
    return (
      <main className="mx-auto max-w-xl px-4 py-12">
        <div className="rounded-xl border border-rose-200 bg-white p-6 text-center shadow-sm dark:border-rose-900 dark:bg-slate-900">
          <h1 className="text-lg font-semibold text-slate-900 dark:text-white">Workspace Unavailable</h1>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">{error}</p>
        </div>
      </main>
    );
  }

  const badge = APPROVAL_BADGE[workspace.approvalStatus] || APPROVAL_BADGE.draft;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <header className="border-b border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-3 px-4 py-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-blue-600 dark:text-blue-400">
              BriefReady · Client Live Workspace
            </p>
            <h1 className="text-lg font-bold text-slate-900 dark:text-white">{workspace.title}</h1>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-800 dark:bg-slate-800 dark:text-slate-200">
              Version {workspace.latestVersion}
            </span>
            <span data-testid="workspace-status-badge" className={`rounded-full px-2.5 py-1 text-xs font-semibold ${badge.cls}`}>
              {badge.label}
            </span>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-4xl space-y-6 px-4 py-6">
        {workspace.staleApproval && (
          <div
            role="status"
            className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
          >
            The brief has been updated since Version {workspace.approvedVersion} was approved. Please review Version {workspace.latestVersion} and confirm below.
          </div>
        )}

        {/* Progress updates from freelancer */}
        {workspace.progressUpdates?.length > 0 && (
          <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">Project Updates</h2>
            <ul className="mt-3 space-y-2">
              {workspace.progressUpdates.map((u) => (
                <li key={u.id} className="flex flex-wrap items-start justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-950">
                  <span className="text-slate-800 dark:text-slate-200">{u.text}</span>
                  <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${PROGRESS_BADGE[u.status] || PROGRESS_BADGE.in_progress}`}>
                    {String(u.status || 'in_progress').replace('_', ' ')}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}

        {/* Confirmed Project Brief */}
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            Project Brief (Version {workspace.latestVersion})
          </h2>
          <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
            Only confirmed requirements appear as settled. Everything else is marked “To be confirmed”.
          </p>
          <dl className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
            {(outputs?.briefFields || []).map((f) => {
              const tbc = f.value.trim() === 'To be confirmed';
              return (
                <div key={f.key} className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-950/60">
                  <dt className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{f.label}</dt>
                  <dd className={`mt-1 text-sm ${tbc ? 'italic text-slate-500' : 'font-medium text-slate-900 dark:text-slate-100'}`}>
                    {f.value}
                  </dd>
                </div>
              );
            })}
          </dl>
        </section>

        {/* Deliverables Checklist */}
        {outputs?.checklist?.length > 0 && (
          <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">Confirmed Deliverables</h2>
            <ul className="mt-3 space-y-1.5 text-xs">
              {outputs.checklist.map((item) => (
                <li key={item.id} className="flex items-center gap-2 text-slate-800 dark:text-slate-200">
                  <span className="font-mono text-emerald-700 dark:text-emerald-400">{item.done ? '[x]' : '[ ]'}</span>
                  <span className={item.done ? 'line-through opacity-65' : ''}>{item.text}</span>
                </li>
              ))}
            </ul>
          </section>
        )}

        {/* Open Clarification Questions */}
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            Open Clarification Questions ({outputs?.questions?.length || 0})
          </h2>
          {!outputs?.questions?.length ? (
            <p className="mt-2 text-xs text-emerald-700 dark:text-emerald-300">
              No open clarification questions right now.
            </p>
          ) : (
            <form onSubmit={handleSubmitAnswers} className="mt-3 space-y-3">
              {outputs.questions.map((q, idx) => (
                <div key={q.id} className="space-y-1">
                  <label htmlFor={`ws-q-${q.id}`} className="block text-xs font-medium text-slate-800 dark:text-slate-200">
                    {idx + 1}. {q.question}
                  </label>
                  <input
                    id={`ws-q-${q.id}`}
                    type="text"
                    value={answersMap[q.id] || ''}
                    onChange={(e) => setAnswersMap((prev) => ({ ...prev, [q.id]: e.target.value }))}
                    placeholder="Type your answer…"
                    className="w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-xs text-slate-900 focus:border-blue-500 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
                  />
                </div>
              ))}
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="submit"
                  data-testid="workspace-submit-answers-btn"
                  disabled={submittingAnswers}
                  className="rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                >
                  {submittingAnswers ? 'Sending…' : 'Send Answers to Freelancer'}
                </button>
                {answersNotice && <span className="text-xs text-emerald-700 dark:text-emerald-300">{answersNotice}</span>}
              </div>
            </form>
          )}
        </section>

        {/* Client Approval Workflow */}
        <section
          aria-labelledby="client-approval-heading"
          data-testid="client-approval-section"
          className="rounded-xl border border-blue-200 bg-white p-5 shadow-sm dark:border-blue-900/60 dark:bg-slate-900"
        >
          <h2 id="client-approval-heading" className="text-base font-semibold text-slate-900 dark:text-white">
            Brief Approval & Sign-off (Version {workspace.latestVersion})
          </h2>
          <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
            Your approval applies specifically to Version {workspace.latestVersion}. If scope changes later, a new version will require fresh sign-off.
          </p>

          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="approval-client-name" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Your name (optional)
              </label>
              <input
                id="approval-client-name"
                type="text"
                value={clientName}
                onChange={(e) => setClientName(e.target.value)}
                placeholder="e.g. Alex Chen"
                className="mt-1 w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
            <div>
              <label htmlFor="approval-comment" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Comment / clarification note
              </label>
              <input
                id="approval-comment"
                type="text"
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                placeholder="Optional for approval; required if requesting clarification"
                className="mt-1 w-full rounded-lg border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
              />
            </div>
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="approve-brief-btn"
              disabled={submittingApproval}
              onClick={() => handleApproval('acknowledged')}
              className="rounded-lg bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
            >
              Approve Version {workspace.latestVersion}
            </button>
            <button
              type="button"
              data-testid="request-clarification-btn"
              disabled={submittingApproval}
              onClick={() => handleApproval('clarification_requested')}
              className="rounded-lg border border-rose-400 bg-white px-4 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50 dark:border-rose-800 dark:bg-slate-900 dark:text-rose-300"
            >
              Request Clarification
            </button>
          </div>

          {approvalNotice && (
            <p role="status" className="mt-2 text-xs font-medium text-blue-700 dark:text-blue-300">
              {approvalNotice}
            </p>
          )}

          {workspace.approvals?.length > 0 && (
            <div className="mt-4 border-t border-slate-200 pt-3 dark:border-slate-800">
              <h3 className="text-xs font-semibold text-slate-700 dark:text-slate-300">Approval History</h3>
              <ul className="mt-2 space-y-1.5 text-xs">
                {workspace.approvals.map((ev) => (
                  <li key={ev.id} className="flex flex-wrap items-center justify-between gap-2 rounded bg-slate-50 px-2.5 py-1.5 dark:bg-slate-950">
                    <span>
                      <strong>{ev.decision === 'acknowledged' ? 'Approved' : 'Clarification requested'}</strong>{' '}
                      on v{ev.versionNumber}
                      {ev.clientName ? ` by ${ev.clientName}` : ''}
                      {ev.comment ? ` — “${ev.comment}”` : ''}
                    </span>
                    <span className="text-[11px] text-slate-500">{String(ev.createdAt || '').slice(0, 10)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
