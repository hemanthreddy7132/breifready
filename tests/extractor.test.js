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

      // Questions must be sorted blocking -> high -> medium -> low-medium -> low
      const rank = { blocking: 0, high: 1, medium: 2, 'low-medium': 3, low: 4 };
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

    // Every one of the 12 core brief fields should be populated (not "To be confirmed"),
    // and empty extra constraints should read "None stated" when all 12 decisions are settled
    for (const f of briefFields) {
      expect(f.value).not.toBe('To be confirmed');
    }
    expect(briefFields.find((f) => f.key === 'constraints').value).toBe('None stated');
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

  it('Step 3 regressions: tentative counts, domain dots, currency variants, deliverables, responsibilities, roles, DoD, and store detection', () => {
    // 1. Tentative counts must be Unclear and NOT Confirmed
    for (const phrase of ['maybe 5 screen', 'around 4 pages', 'roughly 3 screens', 'approx 6 views']) {
      const res = analyzeRequest(`Need a website with ${phrase}.`);
      const decMap = new Map(res.decisions.map((d) => [d.key, d]));
      expect(decMap.get('pageCount').status).toBe('Missing');
      expect(res.items.some((i) => i.label === 'Unclear' && i.quote === phrase)).toBe(true);
    }

    // 2. Keep dots in domain names
    const domRes = analyzeRequest('Hosting on Vercel with domain app.test.io. Deadline August 1, 2026.');
    const domDec = domRes.decisions.find((d) => d.key === 'hostingDomain');
    expect(domDec.status).toBe('Confirmed');
    expect(domDec.quote).toContain('app.test.io');

    // 3. Budget variants: 3k USD, $3k, ₹50k
    for (const budgetText of ['Target budget 3k USD.', 'Budget is $3k.', 'Budget: ₹50k.']) {
      const bRes = analyzeRequest(budgetText);
      const bDec = bRes.decisions.find((d) => d.key === 'budget');
      expect(bDec.status).toBe('Confirmed');
      expect(bDec.quote).toBeTruthy();
    }
    // An approximate budget is Unclear, like an approximate page count (DECISIONS.md section 8).
    const approxBudget = analyzeRequest('Target budget around 3k USD.');
    expect(approxBudget.decisions.find((d) => d.key === 'budget').status).toBe('Missing');
    expect(
      approxBudget.items.some((i) => i.label === 'Unclear' && i.decisionKey === 'budget' && i.quote === 'around 3k USD')
    ).toBe(true);

    // 4. Deliverables: WordPress site, SaaS portal, redesign
    for (const delivText of ['Build a WordPress site.', 'Build a SaaS portal.', 'We need a redesign.']) {
      const dRes = analyzeRequest(delivText);
      const dDec = dRes.decisions.find((d) => d.key === 'deliverable');
      expect(dDec.status).toBe('Confirmed');
    }

    // 5. Content supply: "I will send photos", "you write the text"
    for (const cText of ['I will send photos and logo.', 'Need you write the text for the site.']) {
      const cRes = analyzeRequest(cText);
      const cDec = cRes.decisions.find((d) => d.key === 'contentSupply');
      expect(cDec.status).toBe('Confirmed');
    }

    // 6. Users & roles: "Public users only"
    const roleRes = analyzeRequest('Website for Public users only.');
    expect(roleRes.decisions.find((d) => d.key === 'usersRoles').status).toBe('Confirmed');

    // 7. Definition of done: "Done when live with SSL"
    const dodRes = analyzeRequest('Landing page. Done when live with SSL.');
    expect(dodRes.decisions.find((d) => d.key === 'definitionOfDone').status).toBe('Confirmed');

    // 8. "payment" alone must NOT override store keywords into payment-kyc
    const storeDetect = detectProjectType(
      'pls make fastly web site for shoping sell shoes need payment and login page maybe 5 screen'
    );
    expect(storeDetect.projectType.id).toBe('online-store');
  });
});
