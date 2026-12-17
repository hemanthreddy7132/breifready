import { describe, expect, it } from 'vitest';
import { runBenchmark, TARGETS } from '../benchmark/run.mjs';

// Regression floors = the per-split baseline recorded in benchmark/baseline-v1.1.json
// (dataset v1.1.0, extractor before Stage 1 changes). Raise them as the extractor improves;
// never lower them to make a change pass.
const FLOORS = {
  tuning: {
    decisionAccuracy: 0.879, // baseline 422/480 = 87.9%
    confirmedPrecision: 0.852, // baseline 110/129 = 85.3%
    decisionF1: 0.758, // baseline 75.9%
    maxAssumptionErrors: 17,
  },
  heldout: {
    decisionAccuracy: 0.87, // baseline 87.1%
    confirmedPrecision: 0.796, // baseline 79.7%
    decisionF1: 0.747, // baseline 74.8%
    maxAssumptionErrors: 13,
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
