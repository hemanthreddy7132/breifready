import { describe, expect, it } from 'vitest';
import {
  findQuoteMatches,
  isExactGroundedQuote,
  recoverOriginalCasing,
  validateItems,
} from '../src/engine/validator.js';
import { buildHighlightSegments } from '../src/engine/sanitize.js';
import { analyzeRequest } from '../src/engine/extractor.js';
import {
  mergeAiProposals,
  parseStrictAiProposals,
  requestAiExtraction,
} from '../src/engine/aiExtractor.js';

describe('Grounding Validator & Optional AI Layer', () => {
  const sampleText = 'We need a React website with a contact form by June 15, 2026.';

  it('matches exact substrings case-insensitively', () => {
    expect(isExactGroundedQuote(sampleText, 'react website')).toBe(true);
    expect(isExactGroundedQuote(sampleText, 'Contact Form')).toBe(true);
    expect(isExactGroundedQuote(sampleText, 'Shopify store')).toBe(false);
    expect(isExactGroundedQuote(sampleText, '')).toBe(false);
    expect(isExactGroundedQuote(sampleText, '   ')).toBe(false);
  });

  it('downgrades unverified Confirmed/Unclear items to Missing and reports exact verification counts', () => {
    const proposed = [
      {
        id: 'ok-1',
        label: 'Confirmed',
        title: 'Platform',
        quote: 'react',
        note: 'Lowercase quote should match original "React"',
        question: '',
        priority: 'blocking',
      },
      {
        id: 'bad-1',
        label: 'Confirmed',
        title: 'Invented Budget',
        quote: '$5,000',
        note: 'Hallucinated budget not in text',
        question: 'What is your budget?',
        priority: 'blocking',
      },
      {
        id: 'bad-2',
        label: 'Unclear',
        title: 'Invented Vague Word',
        quote: 'ASAP',
        note: 'Not in text',
        question: 'When is it due?',
        priority: 'blocking',
      },
      {
        id: 'miss-1',
        label: 'Missing',
        title: 'Missing Revisions',
        quote: '',
        note: 'No revisions mentioned',
        question: 'How many revisions?',
        priority: 'medium',
      },
    ];

    const { items, stats } = validateItems(sampleText, proposed);

    expect(stats.verifiedQuotes).toBe(1);
    expect(stats.totalAttemptedQuotes).toBe(3);
    expect(stats.failedQuotes).toBe(2);
    expect(stats.label).toBe('1 of 3 quotes verified');

    const okItem = items.find((i) => i.id === 'ok-1');
    expect(okItem.label).toBe('Confirmed');
    expect(okItem.verified).toBe(true);
    expect(okItem.quote).toBe('React'); // Recovered original casing

    const bad1 = items.find((i) => i.id === 'bad-1');
    expect(bad1.label).toBe('Missing');
    expect(bad1.verified).toBe(false);
    expect(bad1.quote).toBe('');
    expect(bad1.rejectedQuote).toBe('$5,000');

    const bad2 = items.find((i) => i.id === 'bad-2');
    expect(bad2.label).toBe('Missing');
    expect(bad2.verified).toBe(false);
    expect(bad2.quote).toBe('');

    const miss1 = items.find((i) => i.id === 'miss-1');
    expect(miss1.label).toBe('Missing');
    expect(miss1.verified).toBeNull();
  });

  it('rejects malformed AI JSON payloads and filters hallucinated AI quotes through validator', () => {
    expect(() => parseStrictAiProposals('not-an-object')).toThrow();
    expect(() => parseStrictAiProposals({ items: [] })).toThrow();

    const parsed = parseStrictAiProposals({
      proposals: [
        {
          label: 'Confirmed',
          title: 'Extra constraint: GDPR compliance',
          quote: 'GDPR compliant',
          note: 'Client explicitly requires GDPR compliance',
          question: '',
          priority: 'high',
          category: 'constraint',
        },
        {
          label: 'Confirmed',
          title: 'Hallucinated SLA',
          quote: '99.99% uptime SLA',
          note: 'Invented by model',
          question: '',
          priority: 'medium',
        },
      ],
    });

    const textWithGdpr = 'Build a React website by June 15, 2026. Must be GDPR compliant.';
    const ruleAnalysis = analyzeRequest(textWithGdpr);
    const merged = mergeAiProposals(textWithGdpr, ruleAnalysis, parsed);

    const gdprItem = merged.items.find((i) => i.title.includes('GDPR'));
    expect(gdprItem.label).toBe('Confirmed');
    expect(gdprItem.verified).toBe(true);

    const hallucinatedItem = merged.items.find((i) => i.title.includes('Hallucinated SLA'));
    expect(hallucinatedItem.label).toBe('Missing');
    expect(hallucinatedItem.verified).toBe(false);
    expect(merged.validatorStats.failedQuotes).toBe(1);
  });

  it('drops AI proposals whose quote overlaps an already confirmed quote in mergeAiProposals', () => {
    const reqText =
      'We are building a cross-platform payment app (iOS and Android) with SOC2 Type II audit.';
    const ruleAnalysis = analyzeRequest(reqText);

    const parsed = parseStrictAiProposals({
      proposals: [
        {
          label: 'Confirmed',
          title: 'Overlapping payment app summary',
          quote: 'We are building a cross-platform payment app (iOS and Android)',
          note: 'Overlaps confirmed "payment app" and "iOS and Android"',
          question: '',
          priority: 'high',
        },
        {
          label: 'Confirmed',
          title: 'Compliance audit requirement',
          quote: 'SOC2 Type II audit',
          note: 'Non-overlapping confirmed constraint',
          question: '',
          priority: 'medium',
        },
      ],
    });

    const merged = mergeAiProposals(reqText, ruleAnalysis, parsed);
    expect(merged.items.some((i) => i.title === 'Overlapping payment app summary')).toBe(false);
    expect(merged.items.filter((i) => i.source === 'ai')).toHaveLength(1);
    expect(merged.items.find((i) => i.source === 'ai').quote).toBe('SOC2 Type II audit');
  });

  it('handles offline, failing, or timing-out AI endpoints gracefully without throwing', async () => {
    const failingFetch = async () => ({
      ok: false,
      status: 503,
      json: async () => ({ error: 'No API key configured' }),
    });
    const res503 = await requestAiExtraction(sampleText, { fetchImpl: failingFetch });
    expect(res503.ok).toBe(false);
    expect(res503.proposals).toEqual([]);
    expect(res503.error).toContain('No API key configured');

    const networkErrorFetch = async () => {
      throw new Error('ECONNREFUSED');
    };
    const resErr = await requestAiExtraction(sampleText, { fetchImpl: networkErrorFetch });
    expect(resErr.ok).toBe(false);
    expect(resErr.proposals).toEqual([]);
  });

  it('recovers exact original casing and highlight offsets with Unicode case-folding expansions like dotted capital İ', () => {
    const turkishText = 'İstanbul React website for İzmir cafe with 🚀 fast delivery.';

    // Dotted capital İ expands to 2 code units ("i\u0307") on .toLowerCase()
    expect(isExactGroundedQuote(turkishText, 'react website')).toBe(true);
    expect(recoverOriginalCasing(turkishText, 'react website')).toBe('React website');
    expect(recoverOriginalCasing(turkishText, 'i\u0307stanbul')).toBe('İstanbul');
    expect(recoverOriginalCasing(turkishText, 'i\u0307zmir cafe')).toBe('İzmir cafe');
    expect(recoverOriginalCasing(turkishText, 'fast delivery')).toBe('fast delivery');

    const matches = findQuoteMatches(turkishText, 'react website');
    expect(matches).toHaveLength(1);
    expect(turkishText.slice(matches[0].start, matches[0].end)).toBe('React website');

    // Highlight segments must align to exact original text without offset drift
    const segments = buildHighlightSegments(turkishText, [
      { id: 'u1', label: 'Confirmed', quote: 'React website', verified: true },
      { id: 'u2', label: 'Confirmed', quote: 'İzmir cafe', verified: true },
      { id: 'u3', label: 'Unclear', quote: 'fast', verified: true },
    ]);
    expect(segments.map((s) => s.text).join('')).toBe(turkishText);
    const highlighted = segments.filter((s) => s.highlighted).map((s) => s.text);
    expect(highlighted).toEqual(['React website', 'İzmir cafe', 'fast']);
  });

  it('rejects AI Confirmed proposals whose quotes are negated, questioned, hedged, or hypothetical', () => {
    const trickyText =
      'Build a marketing website. We do not need Stripe checkout. Do you provide hosting? Maybe we could add a blog. If we add a mobile app later, would it cost extra? Must be WCAG AA accessible.';
    const ruleAnalysis = analyzeRequest(trickyText);

    const parsed = parseStrictAiProposals({
      proposals: [
        { label: 'Confirmed', title: 'Stripe checkout', quote: 'Stripe checkout', note: 'Negated in text', priority: 'high' },
        { label: 'Confirmed', title: 'Hosting included', quote: 'provide hosting', note: 'Question in text', priority: 'medium', decisionKey: 'hostingDomain' },
        { label: 'Confirmed', title: 'Blog feature', quote: 'a blog', note: 'Hedged in text', priority: 'medium', decisionKey: 'featureList' },
        { label: 'Confirmed', title: 'Mobile app', quote: 'a mobile app', note: 'Hypothetical in text', priority: 'high', decisionKey: 'platform' },
        { label: 'Confirmed', title: 'Accessibility', quote: 'WCAG AA accessible', note: 'Explicitly required', priority: 'high' },
      ],
    });

    const merged = mergeAiProposals(trickyText, ruleAnalysis, parsed);

    const byTitle = (t) => merged.items.find((i) => i.title === t);
    expect(byTitle('Stripe checkout').label).toBe('Missing');
    expect(byTitle('Stripe checkout').verified).toBe(false);
    expect(byTitle('Hosting included').label).toBe('Missing');
    expect(byTitle('Blog feature').label).toBe('Missing');
    expect(byTitle('Mobile app').label).toBe('Missing');

    // Genuine affirmative constraint still passes
    expect(byTitle('Accessibility').label).toBe('Confirmed');
    expect(byTitle('Accessibility').verified).toBe(true);
    expect(byTitle('Accessibility').quote).toBe('WCAG AA accessible');

    // Rejected AI Confirmed items must NEVER upgrade Missing decisions
    expect(merged.decisions.find((d) => d.key === 'hostingDomain').status).toBe('Missing');
  });
});
