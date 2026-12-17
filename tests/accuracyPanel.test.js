import { describe, expect, it } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { AccuracyPanel } from '../src/components/AccuracyPanel.jsx';
import results from '../benchmark/results.json';

const pct = (x) => `${(x * 100).toFixed(1)}%`;

describe('AccuracyPanel', () => {
  const html = renderToStaticMarkup(React.createElement(AccuracyPanel));

  it('shows the committed held-out, tuning and always-Missing numbers', () => {
    expect(html).toContain(pct(results.heldout.decisionAccuracy));
    expect(html).toContain(pct(results.heldout.confirmedPrecision));
    expect(html).toContain(pct(results.heldout.decisionF1));
    expect(html).toContain(pct(results.tuning.decisionAccuracy));
    expect(html).toContain(pct(results.alwaysMissing.heldout.decisionAccuracy));
  });

  it('discloses that the data was authored by the AI agent', () => {
    expect(html).toContain('written by the AI coding agent');
  });

  it('reports an unmet target honestly', () => {
    const missed = { ...results, heldout: { ...results.heldout, decisionF1: 0.5 } };
    const out = renderToStaticMarkup(React.createElement(AccuracyPanel, { data: missed }));
    expect(out).toContain('50.0%');
    expect(out).toContain('(target not met)');
  });
});
