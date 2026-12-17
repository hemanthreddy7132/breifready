import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { ErrorBoundary, ErrorFallback } from '../src/components/ErrorBoundary.jsx';

// The browser behaviour (a real render error in the built app) is covered in e2e/stage4.spec.js.
describe('ErrorBoundary', () => {
  it('turns a render error into fallback state', () => {
    const err = new Error('boom');
    expect(ErrorBoundary.getDerivedStateFromError(err)).toEqual({ error: err });
  });

  it('renders its children when nothing failed', () => {
    const html = renderToStaticMarkup(React.createElement(ErrorBoundary, null, React.createElement('p', null, 'App is fine')));
    expect(html).toBe('<p>App is fine</p>');
  });

  it('after an error, shows a recovery message with Reload and never an empty page', () => {
    const b = new ErrorBoundary({ children: React.createElement('p', null, 'never shown') });
    b.state = { error: new Error('boom'), confirmReset: false };
    const html = renderToStaticMarkup(b.render());
    expect(html).toContain('Something went wrong on this page');
    expect(html).toContain('>Reload</button>');
    expect(html).toContain('role="alert"');
    expect(html).not.toContain('never shown');
    expect(html).not.toContain('boom'); // no error details shown to the person
  });

  it('Reload calls the reload function; "Start fresh" asks before deleting', async () => {
    const reload = vi.fn();
    const b = new ErrorBoundary({ reload });
    b.setState = (patch) => Object.assign(b.state, patch);
    b.state = { error: new Error('x'), confirmReset: false };
    b.reload();
    expect(reload).toHaveBeenCalledTimes(1);
    await b.reset();
    expect(b.state.confirmReset).toBe(true);
    expect(reload).toHaveBeenCalledTimes(1); // nothing deleted or reloaded on the first click
    const html = renderToStaticMarkup(b.render());
    expect(html).toContain('Yes, delete and reload');
  });

  it('fallback buttons are real buttons (keyboard reachable)', () => {
    const html = renderToStaticMarkup(React.createElement(ErrorFallback, { onReload() {}, onReset() {}, confirmReset: false }));
    expect((html.match(/<button type="button"/g) || []).length).toBe(2);
  });
});
