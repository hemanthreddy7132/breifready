import { describe, expect, it } from 'vitest';
import { analyzeRequest } from '../src/engine/extractor.js';
import { buildBriefOutputs } from '../src/engine/briefBuilder.js';

// Sentences written for this test file only (not taken from benchmark/dataset.json).
const decision = (text, key) => analyzeRequest(text).decisions.find((d) => d.key === key);
const confirmedFeatures = (text) =>
  analyzeRequest(text).items.filter((i) => i.label === 'Confirmed' && i.category === 'feature').map((i) => i.quote);

describe('Context guard: hedged values are not Confirmed', () => {
  it.each([
    ['Launch is possibly by April 9, 2028.', 'deadline'],
    ['We might go with Flutter for the app.', 'platform'],
    ['Probably 3 rounds of revisions would be fine.', 'revisions'],
    ['Hosting will probably be on Vercel.', 'hostingDomain'],
    ['Budget maybe $9k, not decided.', 'budget'],
    ['Deadline TBD, ideally end of June 2028.', 'deadline'],
  ])('"%s" leaves %s Missing and raises an Unclear item quoting the hedge', (text, key) => {
    const res = analyzeRequest(text);
    expect(res.decisions.find((d) => d.key === key).status).toBe('Missing');
    const unclear = res.items.find((i) => i.label === 'Unclear' && i.decisionKey === key && i.category === 'hedged');
    expect(unclear).toBeTruthy();
    expect(text).toContain(unclear.quote);
  });

  it('keeps firm values Confirmed', () => {
    expect(decision('Deadline is April 9, 2028.', 'deadline').status).toBe('Confirmed');
    expect(decision('Built with Flutter.', 'platform').status).toBe('Confirmed');
    expect(decision('Includes 3 rounds of revisions.', 'revisions').status).toBe('Confirmed');
    expect(decision('Budget is $9k.', 'budget').status).toBe('Confirmed');
  });

  it('a hedge in one clause does not undo a firm value in another', () => {
    const d = decision('Budget is $9k, and we might add a blog later.', 'budget');
    expect(d.status).toBe('Confirmed');
    expect(d.quote).toContain('$9k');
  });

  it('a firm value later in the text is used when an earlier one is hedged', () => {
    const d = decision('Maybe by May 1, 2028. Final deadline is June 15, 2028.', 'deadline');
    expect(d.status).toBe('Confirmed');
    expect(d.quote).toContain('June 15, 2028');
  });
});

describe('Context guard: questions are not Confirmed', () => {
  it.each([
    ['Can you host it on Netlify?', 'hostingDomain'],
    ['Would $2,000 cover it?', 'budget'],
    ['Is it possible to finish by July 3, 2028?', 'deadline'],
    ['Should we use WordPress?', 'platform'],
  ])('"%s" leaves %s Missing', (text, key) => {
    const res = analyzeRequest(text);
    expect(res.decisions.find((d) => d.key === key).status).toBe('Missing');
    expect(res.items.some((i) => i.label === 'Unclear' && i.decisionKey === key && i.category === 'question')).toBe(true);
  });

  it('a question about price still keeps the stated deliverable', () => {
    expect(decision('We need a landing page. Is $700 enough?', 'deliverable').status).toBe('Confirmed');
  });
});

describe('Context guard: negated items are not Confirmed', () => {
  it('drops negated features and keeps the wanted ones', () => {
    expect(confirmedFeatures('We do not need a shopping cart, just a contact form.')).toEqual(['contact form']);
    expect(confirmedFeatures('No push notifications. We want a booking calendar.')).toEqual(['booking calendar']);
    expect(confirmedFeatures('A checkout without PayPal.')).toEqual(['checkout']);
  });

  it('does not confirm a platform the client is moving away from', () => {
    const d = decision("We aren't using WordPress anymore; build it in React.", 'platform');
    expect(d.status).toBe('Confirmed');
    expect(d.quote).toBe('React');
  });

  it('limit phrases are not negations', () => {
    expect(decision('Deliver no later than March 3, 2028.', 'deadline').status).toBe('Confirmed');
  });

  it('negation still settles users/roles and revisions', () => {
    expect(decision('No login required for visitors.', 'usersRoles').status).toBe('Confirmed');
    expect(decision('Fixed price, no revisions.', 'revisions').status).toBe('Confirmed');
  });
});

describe('Context guard feeds the client questions', () => {
  it('asks to confirm a hedged deadline, quoting the hedge, in one question', () => {
    const text = 'Need a website. Possibly by April 9, 2028.';
    const res = analyzeRequest(text);
    const { questions } = buildBriefOutputs(res.items, res.decisions);
    const deadlineQs = questions.filter((q) => q.decisionKey === 'deadline');
    expect(deadlineQs).toHaveLength(1);
    expect(deadlineQs[0].question).toContain('Possibly by April 9, 2028');
  });
});
