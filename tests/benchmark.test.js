import { describe, expect, it } from 'vitest';
import { runBenchmark, TARGETS } from '../benchmark/run.mjs';

// Regression floors = the measured baseline (benchmark/baseline-v1.json).
// Raise them when the extractor improves; never lower them to make a change pass.
const FLOORS = {
  confirmedPrecision: 0.832, // baseline 169/203 = 83.25%
  decisionF1: 0.754, // baseline 75.5%
  decisionAccuracy: 0.875, // baseline 87.6%
  maxAssumptionErrors: 30, // baseline: 30 Confirmed items overlap negated/hedged/question phrases
};

describe('Extractor accuracy benchmark (benchmark/dataset.json)', () => {
  const result = runBenchmark();

  it('does not regress below the recorded baseline', () => {
    expect(result.confirmedItems.precision).toBeGreaterThanOrEqual(FLOORS.confirmedPrecision);
    expect(result.decision.f1).toBeGreaterThanOrEqual(FLOORS.decisionF1);
    expect(result.decision.accuracy).toBeGreaterThanOrEqual(FLOORS.decisionAccuracy);
    expect(result.confirmedItems.assumptionErrors).toBeLessThanOrEqual(FLOORS.maxAssumptionErrors);
  });

  it('keeps the published targets unchanged', () => {
    expect(TARGETS).toEqual({ confirmedPrecision: 0.9, decisionF1: 0.8 });
  });
});
