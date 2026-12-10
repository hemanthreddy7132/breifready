import { describe, expect, it } from 'vitest';
import { TEST_FIXTURES } from './fixtures.js';
import { analyzeRequest } from '../src/engine/extractor.js';
import { detectProjectType } from '../src/engine/projectDetector.js';
import { buildBriefOutputs } from '../src/engine/briefBuilder.js';
import { buildHighlightSegments, escapeHtml } from '../src/engine/sanitize.js';

describe('BriefReady Extractor & Brief Builder (14 Sample Fixtures)', () => {
  for (const fx of TEST_FIXTURES) {
    it(`${fx.id}: ${fx.description}`, () => {
      const result = analyzeRequest(fx.input);
      const detected = detectProjectType(fx.input);
      const { briefFields, checklist, questions } = buildBriefOutputs(
        result.items,
        result.decisions
      );

      if (fx.expectedEmpty) {
        expect(result.isEmpty).toBe(true);
        expect(result.items).toHaveLength(0);
        expect(result.validatorStats.label).toBe('0 of 0 quotes verified');
        expect(checklist).toHaveLength(0);
        for (const field of briefFields) {
          expect(field.value).toBe('To be confirmed');
        }
        return;
      }

      expect(result.isEmpty).toBe(false);
      expect(detected.projectType.id).toBe(fx.expectedProjectType);

      // Every active Confirmed / Unclear item must have passed quote verification
      expect(result.validatorStats.failedQuotes).toBe(0);
      for (const item of result.items) {
        if (item.label === 'Confirmed' || item.label === 'Unclear') {
          expect(item.verified).toBe(true);
          expect(fx.input.toLowerCase()).toContain(item.quote.toLowerCase());
        }
      }

      // Check expected Confirmed decisions
      const decisionMap = new Map(result.decisions.map((d) => [d.key, d]));
      for (const key of fx.expectedConfirmedDecisions) {
        expect(decisionMap.get(key)?.status).toBe('Confirmed');
      }

      // Check expected Missing decisions
      for (const key of fx.expectedMissingDecisions) {
        expect(decisionMap.get(key)?.status).toBe('Missing');
        const matchingBrief = briefFields.find((f) => f.key === key);
        if (matchingBrief) {
          expect(matchingBrief.value).toBe('To be confirmed');
        }
      }

      // Check expected Confirmed quotes
      const confirmedQuotesLower = result.items
        .filter((i) => i.label === 'Confirmed')
        .map((i) => i.quote.toLowerCase());
      for (const expectedQuote of fx.expectedConfirmedQuotes || []) {
        expect(
          confirmedQuotesLower.some((q) => q.includes(expectedQuote.toLowerCase()))
        ).toBe(true);
      }

      // Check expected Unclear quotes
      const unclearQuotesLower = result.items
        .filter((i) => i.label === 'Unclear')
        .map((i) => i.quote.toLowerCase());
      for (const expectedUnclear of fx.expectedUnclearQuotes || []) {
        expect(unclearQuotesLower).toContain(expectedUnclear.toLowerCase());
      }

      // Questions must be sorted blocking -> high -> medium -> low
      const rank = { blocking: 0, high: 1, medium: 2, low: 3 };
      for (let i = 1; i < questions.length; i += 1) {
        expect(rank[questions[i - 1].priority]).toBeLessThanOrEqual(
          rank[questions[i].priority]
        );
      }
    });
  }

  it('settles all 12 decisions and leaves zero "To be confirmed" brief fields on fixture 14', () => {
    const completeFixture = TEST_FIXTURES.find((f) => f.id === '14-complete-spec-settles-everything');
    const result = analyzeRequest(completeFixture.input);
    const { briefFields, questions, checklist } = buildBriefOutputs(
      result.items,
      result.decisions
    );

    expect(result.decisions.every((d) => d.status === 'Confirmed')).toBe(true);
    expect(questions).toHaveLength(0);
    expect(checklist.length).toBeGreaterThanOrEqual(4);

    // Every one of the 12 core brief fields should be populated (not "To be confirmed")
    const coreFields = briefFields.filter((f) => f.key !== 'constraints');
    for (const f of coreFields) {
      expect(f.value).not.toBe('To be confirmed');
    }
  });

  it('escapes HTML tags safely and reconstructs exact plain text in highlight segments', () => {
    const htmlFixture = TEST_FIXTURES.find((f) => f.id === '08-html-xss-tags');
    const escaped = escapeHtml(htmlFixture.input);
    expect(escaped).not.toContain('<script>');
    expect(escaped).toContain('&lt;script&gt;');

    const result = analyzeRequest(htmlFixture.input);
    const segments = buildHighlightSegments(result.rawText, result.items);
    const reconstructed = segments.map((s) => s.text).join('');
    expect(reconstructed).toBe(result.rawText);
  });
});
