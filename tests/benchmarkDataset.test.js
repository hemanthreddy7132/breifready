import { describe, expect, it } from 'vitest';
import { checkDataset, loadDataset } from '../benchmark/check-dataset.mjs';

describe('Benchmark dataset integrity (benchmark/LABELLING.md)', () => {
  it('has 60+ requests and every gold quote is an exact substring of its request', () => {
    const result = checkDataset(loadDataset());
    expect(result.errors).toEqual([]);
    expect(result.count).toBeGreaterThanOrEqual(60);
  });
});
