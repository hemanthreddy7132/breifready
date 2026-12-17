import { describe, expect, it } from 'vitest';
import { runBenchmark, TARGETS } from '../benchmark/run.mjs';

// Regression floors. Pre-Stage-1 baseline (dataset v1.1.0) is in benchmark/baseline-v1.1.json;
// floors were raised to the measured result after the context guard (hedging / questions / negation).
// Raise them as the extractor improves; never lower them to make a change pass.
const FLOORS = {
  tuning: {
    decisionAccuracy: 0.91, // 437/480 = 91.0% (baseline 87.9%)
    confirmedPrecision: 0.973, // 112/115 = 97.4% (baseline 85.3%)
    decisionF1: 0.816, // 81.7% (baseline 75.9%)
    maxAssumptionErrors: 1, // baseline 17
  },
  heldout: {
    decisionAccuracy: 0.905, // 239/264 = 90.5% (baseline 87.1%)
    confirmedPrecision: 0.966, // 57/59 = 96.6% (baseline 79.7%)
    decisionF1: 0.793, // 79.4% (baseline 74.8%)
    maxAssumptionErrors: 0, // baseline 13
  },
};

describe('Extractor accuracy benchmark (benchmark/dataset.json)', () => {
  for (const split of ['tuning', 'heldout']) {
    it(`${split} split does not regress below its recorded baseline`, () => {
      const r = runBenchmark(undefined, { split });
      const f = FLOORS[split];
      expect(r.decision.accuracy).toBeGreaterThanOrEqual(f.decisionAccuracy);
      expect(r.confirmedItems.precision).toBeGreaterThanOrEqual(f.confirmedPrecision);
      expect(r.decision.f1).toBeGreaterThanOrEqual(f.decisionF1);
      expect(r.confirmedItems.assumptionErrors).toBeLessThanOrEqual(f.maxAssumptionErrors);
    });
  }

  it('keeps the published targets unchanged', () => {
    expect(TARGETS).toEqual({ decisionAccuracy: 0.8, confirmedPrecision: 0.9, decisionF1: 0.8 });
  });
});
