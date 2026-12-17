import React from 'react';
import { createLocalStore } from '../engine/localStore.js';
import { clearRequestDraft } from '../engine/requestDraft.js';

/** What a person sees instead of a white screen when a page fails to render. */
export function ErrorFallback({ onReload, onReset, confirmReset, onCancelReset }) {
  return (
    <main className="min-h-screen bg-slate-50 px-4 py-10 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <section
        role="alert"
        data-testid="error-boundary"
        className="mx-auto max-w-xl rounded-xl border border-rose-300 bg-white p-6 shadow-sm dark:border-rose-800 dark:bg-slate-900"
      >
        <h1 className="text-lg font-semibold">Something went wrong on this page</h1>
        <p className="mt-2 text-sm text-slate-700 dark:text-slate-300">
          BriefReady hit an unexpected error while drawing the page. Nothing was sent anywhere. Reloading usually fixes it;
          your request and versions saved in this browser are kept.
        </p>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onReload}
            className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2"
          >
            Reload
          </button>
          {confirmReset ? (
            <>
              <span className="text-xs text-rose-800 dark:text-rose-200">Delete the request and versions saved in this browser?</span>
              <button type="button" onClick={onReset} className="rounded-lg bg-rose-600 px-3 py-2 text-sm font-semibold text-white hover:bg-rose-700">
                Yes, delete and reload
              </button>
              <button type="button" onClick={onCancelReset} className="rounded-lg border border-slate-300 px-3 py-2 text-sm dark:border-slate-700">
                Cancel
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={onReset}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              Still broken? Start fresh
            </button>
          )}
        </div>
      </section>
    </main>
  );
}

export class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null, confirmReset: false };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error) {
    // Local only: never sent anywhere, and never includes request or reply text.
    console.warn('[BriefReady] Render error caught by the error boundary:', error?.name || 'Error');
  }

  reload = () => {
    (this.props.reload || (() => window.location.reload()))();
  };

  reset = async () => {
    if (!this.state.confirmReset) {
      this.setState({ confirmReset: true });
      return;
    }
    await createLocalStore().clear();
    // Unsent drafts too (step 1 request, questionnaire answers): a draft that breaks the page must not come back.
    clearRequestDraft();
    try {
      for (const k of Object.keys(window.sessionStorage)) if (k.startsWith('briefready.qnDraft.v1:')) window.sessionStorage.removeItem(k);
    } catch {
      // storage blocked
    }
    this.reload();
  };

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <ErrorFallback
        onReload={this.reload}
        onReset={this.reset}
        confirmReset={this.state.confirmReset}
        onCancelReset={() => this.setState({ confirmReset: false })}
      />
    );
  }
}
