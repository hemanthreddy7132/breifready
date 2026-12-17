import { describe, expect, it } from 'vitest';
import { analyzeRequest } from '../src/engine/extractor.js';
import { maskOutsideSources, matchReply } from '../src/engine/replyMatcher.js';
import { applyReply, createChain, latestVersion, versionOutputs } from '../src/engine/versions.js';
import { buildQuestionnaireReply, DECISION_REPLY_LABELS, labelHintKey } from '../src/engine/questionnaireReply.js';
import { cleanQuestionnaireText, deletionDate, QUESTIONNAIRE_LIMITS, retentionSentence } from '../src/engine/questionnaireLimits.js';
import { FIXED_DECISIONS } from '../src/data/decisionList.js';

// Written for this file: a request with several open decisions.
const REQUEST =
  'We run a small bakery and need a website on WordPress with an online order form and a gallery page. Please keep it warm and friendly.';
const chain = createChain(REQUEST, analyzeRequest(REQUEST), new Date('2027-02-01T09:00:00Z'));
const version = latestVersion(chain);
const openQuestions = versionOutputs(version).questions;
const qFor = (key) => {
  const q = openQuestions.find((x) => x.decisionKey === key);
  if (!q) throw new Error(`no open question for ${key}`);
  return { id: `q-${key}`, text: q.question, decisionKey: key };
};

const importReply = (questions, answers) => {
  const built = buildQuestionnaireReply(questions, answers);
  return { built, match: matchReply({ version, replyText: built.text, openQuestions, sourceTexts: built.sourceTexts }) };
};

describe('questionnaire import format', () => {
  it('has a reply label for every fixed decision, and the matcher reads each label as that decision', () => {
    for (const d of FIXED_DECISIONS) {
      expect(DECISION_REPLY_LABELS[d.key], d.key).toBeTruthy();
      expect(labelHintKey(DECISION_REPLY_LABELS[d.key])).toBe(d.key);
    }
  });

  it('builds one line per answered question, in questionnaire order, skipping blanks; sources are the answers', () => {
    const questions = [
      { id: 'q1', text: 'Budget?', decisionKey: 'budget' },
      { id: 'q2', text: 'Deadline?', decisionKey: 'deadline' },
      { id: 'q3', text: 'Anything else?', decisionKey: null },
    ];
    const { text, sourceTexts, answeredCount } = buildQuestionnaireReply(questions, [
      { id: 'q3', answer: 'We also sell\nbirthday cakes.' },
      { id: 'q2', answer: '   ' },
      { id: 'q1', answer: 'Around 2,500 euros' },
    ]);
    expect(text).toBe('Budget: Around 2,500 euros\nWe also sell birthday cakes.');
    expect(sourceTexts).toEqual(['Around 2,500 euros', 'We also sell birthday cakes.']);
    expect(answeredCount).toBe(2);
  });

  it('returns empty text when nothing was answered', () => {
    expect(buildQuestionnaireReply([{ id: 'q1', text: 'Budget?', decisionKey: 'budget' }], [])).toEqual({ text: '', sourceTexts: [], answeredCount: 0 });
  });
});

describe('imported answers in the reply loop', () => {
  it('turns clear answers into verified proposals quoting only the client’s words', () => {
    const questions = [qFor('budget'), qFor('deadline'), qFor('hostingDomain')];
    const { match } = importReply(questions, [
      { id: 'q-budget', answer: 'We can spend $2,800 in total.' },
      { id: 'q-deadline', answer: 'It must be live by March 20, 2027.' },
      { id: 'q-hostingDomain', answer: 'We already have hosting with SiteGround and own sweetcrumb.com.' },
    ]);
    expect(match.status).toBe('ok');
    const byKey = Object.fromEntries(match.updates.map((p) => [p.decisionKey, p]));
    expect(byKey.budget.toStatus).toBe('Confirmed');
    expect(byKey.deadline.toStatus).toBe('Confirmed');
    expect(byKey.hostingDomain.toStatus).toBe('Confirmed');
    for (const p of [...match.updates, ...match.changes, ...match.newScope]) {
      for (const q of p.quotes) {
        expect(['Budget', 'Deadline', 'Hosting and domain'].some((l) => q.startsWith(`${l}:`))).toBe(false);
        expect(
          ['We can spend $2,800 in total.', 'It must be live by March 20, 2027.', 'We already have hosting with SiteGround and own sweetcrumb.com.'].some((a) =>
            a.toLowerCase().includes(q.toLowerCase())
          )
        ).toBe(true);
      }
    }
    expect(match.unverified).toEqual([]);
  });

  it('keeps hedged or questioning answers Unclear (must not become Confirmed)', () => {
    const { match } = importReply([qFor('budget'), qFor('deadline')], [
      { id: 'q-budget', answer: 'Maybe around 3k, not sure yet.' },
      { id: 'q-deadline', answer: 'Could you suggest a realistic date?' },
    ]);
    const confirmed = match.updates.filter((p) => p.toStatus === 'Confirmed').map((p) => p.decisionKey);
    expect(confirmed).not.toContain('budget');
    expect(confirmed).not.toContain('deadline');
  });

  it('ignores uninformative answers ("yes", "ok") instead of confirming anything', () => {
    const { match } = importReply([qFor('budget'), qFor('revisions')], [
      { id: 'q-budget', answer: 'ok' },
      { id: 'q-revisions', answer: 'yes' },
    ]);
    expect(match.nothingMatched).toBe(true);
  });

  it('never accepts a quote that is only in BriefReady’s labels (sourceTexts check)', () => {
    const replyText = 'Budget: $6,000 for everything';
    const ok = matchReply({ version, replyText, openQuestions, sourceTexts: ['$6,000 for everything'] });
    expect(ok.updates.find((p) => p.decisionKey === 'budget')?.verified).toBe(true);

    const refused = matchReply({ version, replyText, openQuestions, sourceTexts: ['something the client wrote elsewhere'] });
    expect(refused.updates).toEqual([]);
    expect(refused.unverified.some((u) => /inside one of the client's answers/.test(u.reason))).toBe(true);
  });

  it('an answer that repeats the label word is still read (the extractor never sees the labels)', () => {
    // Without masking, the extractor quoted "Hosting and domain: Hosting will be…" and "Definition of
    // done: <b>Done…", which the source check then (correctly) refused, losing both answers.
    const reply =
      'Hosting and domain: Hosting will be on SiteGround and we already own sweetcrumb.com.\nDefinition of done: <b>Done</b> when 15 cakes are listed and the order form emails us.';
    const sources = ['Hosting will be on SiteGround and we already own sweetcrumb.com.', '<b>Done</b> when 15 cakes are listed and the order form emails us.'];
    const res = matchReply({ version, replyText: reply, openQuestions, sourceTexts: sources });
    const hosting = res.updates.find((p) => p.decisionKey === 'hostingDomain');
    expect(hosting?.toStatus).toBe('Confirmed');
    expect(hosting.quotes.join(' ')).not.toMatch(/Hosting and domain:/);
    const done = res.updates.find((p) => p.decisionKey === 'definitionOfDone');
    expect(done).toBeTruthy();
    expect(done.quotes.join(' ')).not.toMatch(/Definition of done:/);
    expect(res.unverified).toEqual([]);
  });

  it('maskOutsideSources keeps the answers and newlines, blanks everything else, same length', () => {
    const text = 'Budget: $5,000\nNotes: none';
    const masked = maskOutsideSources(text, ['$5,000']);
    expect(masked).toHaveLength(text.length);
    expect(masked).toBe('        $5,000\n           ');
  });

  it('AI proposals over imported answers must also quote the client’s answers', () => {
    const replyText = 'Pages: Home, Menu, Order, Gallery and Contact';
    const res = matchReply({
      version,
      replyText,
      openQuestions,
      sourceTexts: ['Home, Menu, Order, Gallery and Contact'],
      aiProposals: [{ decisionKey: 'designStyle', label: 'Confirmed', quote: 'Pages:', title: 'Design style' }],
    });
    expect(res.unverified.some((u) => u.source === 'ai')).toBe(true);
    expect(res.updates.some((p) => p.matchedBy === 'ai')).toBe(false);
  });

  it('HTML in an answer stays plain text and creates nothing executable; only real values are proposed', () => {
    const { built, match } = importReply([qFor('budget')], [{ id: 'q-budget', answer: '<script>alert(1)</script> Budget is $3,100.' }]);
    expect(built.text).toContain('<script>');
    const p = match.updates.find((x) => x.decisionKey === 'budget');
    expect(p.quotes.join(' ')).not.toMatch(/<script|alert/);
  });

  it('nothing applies until accepted; an accepted imported answer creates version 2 with the quote', () => {
    const { built, match } = importReply([qFor('budget')], [{ id: 'q-budget', answer: 'We can spend $2,800 in total.' }]);
    const p = match.updates.find((x) => x.decisionKey === 'budget');
    expect(applyReply(chain, { replyText: built.text, match, accepted: new Set(), choices: {} }).error).toBe('nothing-accepted');
    const res = applyReply(chain, { replyText: built.text, match, accepted: new Set([p.id]), choices: {}, label: 'Questionnaire answers' });
    expect(res.version.number).toBe(2);
    const budget = res.version.decisions.find((d) => d.key === 'budget');
    expect(budget.status).toBe('Confirmed');
    expect(res.version.items.some((it) => it.decisionKey === 'budget' && it.quote === p.quotes[0])).toBe(true);
  });
});

describe('questionnaire text cleaning and limits', () => {
  it('drops control characters, normalises line endings and trims', () => {
    expect(cleanQuestionnaireText(' a\r\nb\u0000c\u001b ')).toBe('a\nbc');
    expect(cleanQuestionnaireText('Title\nwith\tbreaks', { singleLine: true })).toBe('Title with breaks');
    expect(cleanQuestionnaireText(5)).toBe('');
  });

  it('limits match the migration constraints (title 120, note 1000)', () => {
    expect(QUESTIONNAIRE_LIMITS.titleMax).toBe(120);
    expect(QUESTIONNAIRE_LIMITS.noteMax).toBe(1000);
    expect(QUESTIONNAIRE_LIMITS.expiryDays).toEqual([1, 3, 7, 14]);
    expect(QUESTIONNAIRE_LIMITS.defaultExpiryDays).toBe(7);
  });
});

describe('retention wording', () => {
  it('states expiry, the 7 extra days and deletion, before and after creating', () => {
    expect(retentionSentence({ expiryDays: 3 })).toBe(
      'The link expires after 3 days. After that, the answers stay readable to you (owner link) for 7 more days, then they are deleted.'
    );
    expect(retentionSentence({ expiryDays: 1 })).toMatch(/^The link expires after 1 day\. /);
    const withDates = retentionSentence({ expiresAt: '2027-03-01T12:00:00.000Z', audience: 'client' });
    expect(withDates).toMatch(/^The link expires on .+2027\. After that, the answers stay readable to the person who sent it for 7 more days, then they are deleted \(by .+2027\)\.$/);
  });

  it('deletion date is expiry + retention days', () => {
    expect(deletionDate('2027-03-01T12:00:00.000Z')).toBe('2027-03-08T12:00:00.000Z');
    expect(deletionDate('2027-03-01T12:00:00.000Z', 2)).toBe('2027-03-03T12:00:00.000Z');
    expect(QUESTIONNAIRE_LIMITS.retentionDays).toBe(7);
  });
});
