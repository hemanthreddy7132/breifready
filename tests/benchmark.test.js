import { describe, expect, it } from 'vitest';
import { runBenchmark, TARGETS } from '../benchmark/run.mjs';

// Regression floors. Pre-Stage-1 baseline (dataset v1.1.0) is in benchmark/baseline-v1.1.json;
// tuning floors are raised to each measured tuning result during Stage 1.
// Raise them as the extractor improves; never lower them to make a change pass.
const FLOORS = {
  tuning: {
    decisionAccuracy: 0.983, // 472/480 = 98.3% (baseline 87.9%)
    confirmedPrecision: 1, // 153/153 = 100% (baseline 85.3%)
    decisionF1: 0.9705, // 0.97059 = 97.1% (baseline 75.9%)
    maxAssumptionErrors: 0, // baseline 17
  },
  // Held-out floors were held at the pre-Stage-1 baseline while tuning was in progress, then set
  // to the single --final evaluation (17 Dec 2026), after tuning stopped. See benchmark/REPORT.md.
  heldout: {
    decisionAccuracy: 0.9318, // 246/264 = 93.2% (baseline 87.1%)
    confirmedPrecision: 0.955, // 64/67 = 95.5% (baseline 79.7%)
    decisionF1: 0.8507, // 85.1% (baseline 74.8%)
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

  it('the committed results.json matches the current scorer (the in-app panel reads it)', async () => {
    const { default: committed } = await import('../benchmark/results.json');
    for (const split of ['tuning', 'heldout']) {
      const r = runBenchmark(undefined, { split });
      expect(committed[split].decisionAccuracy).toBeCloseTo(r.decision.accuracy, 4);
      expect(committed[split].confirmedPrecision).toBeCloseTo(r.confirmedItems.precision, 4);
      expect(committed[split].decisionF1).toBeCloseTo(r.decision.f1, 4);
    }
  });

  it('keeps the published targets unchanged', () => {
    expect(TARGETS).toEqual({ decisionAccuracy: 0.8, confirmedPrecision: 0.9, decisionF1: 0.8 });
  });
});
