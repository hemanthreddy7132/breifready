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
  // Held-out floors stay at the recorded pre-Stage-1 baseline (baseline-v1.1.json) while tuning
  // is in progress: a held-out floor that moves with tuning would leak held-out signal into
  // tuning. They are raised to the --final results once tuning has stopped.
  heldout: {
    decisionAccuracy: 0.87, // baseline 87.1%
    confirmedPrecision: 0.796, // baseline 79.7%
    decisionF1: 0.747, // baseline 74.8%
    maxAssumptionErrors: 13, // baseline 13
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
