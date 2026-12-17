import { VAGUE_TERMS } from '../data/vagueWords.js';

// Vague items carry ids like "vague-fast-3"; map them back to their rule.
const vagueRuleForItem = (item) =>
  VAGUE_TERMS.find((rule) => String(item.id || '').startsWith(`${rule.id}-`)) || null;

const PRIORITY_RANK = {
  blocking: 0,
  high: 1,
  medium: 2,
  'low-medium': 3,
  low: 4,
};

/**
 * Client-question priority per decision.
 * high = blocks starting work; medium = shapes the work; low-medium = can be settled later.
 */
export const QUESTION_PRIORITY_BY_DECISION = {
  deliverable: 'high',
  platform: 'high',
  pageCount: 'high',
  featureList: 'high',
  deadline: 'high',
  budget: 'high',
  contentSupply: 'high',
  definitionOfDone: 'high',
  designStyle: 'medium',
  usersRoles: 'medium',
  revisions: 'medium',
  hostingDomain: 'low-medium',
};

// Deliverables or confirmed features that imply people sign in (so users/roles must be settled).
const LOGIN_SIGNALS =
  /\b(?:log[\s-]?in|sign[\s-]?(?:in|up)|signup|register|registration|accounts?|members?(?:hip)?|roles?|role-based|RBAC|SSO|2FA|two-factor|admin|dashboard|portal|SaaS|web\s+app(?:lication)?|payment\s+app(?:lication)?|KYC|wallet)\b/i;

/**
 * True when the confirmed deliverable or confirmed features suggest logins or accounts.
 */
export function deliverableSuggestsLogins(confirmedItems, decisionByKey) {
  const deliverable = decisionByKey.get('deliverable');
  const evidence = [];
  if (deliverable?.status === 'Confirmed' && deliverable.quote) evidence.push(deliverable.quote);
  for (const it of confirmedItems) {
    if (it.quote && (it.decisionKey === 'deliverable' || it.decisionKey === 'featureList' || it.category === 'feature')) {
      evidence.push(it.quote);
    }
  }
  return evidence.some((q) => LOGIN_SIGNALS.test(q));
}

function questionPriorityFor(decisionKey, fallback) {
  if (decisionKey && QUESTION_PRIORITY_BY_DECISION[decisionKey]) {
    return QUESTION_PRIORITY_BY_DECISION[decisionKey];
  }
  // Questions outside the 12 decisions: "blocking" folds into "high".
  const p = String(fallback || 'medium').toLowerCase();
  return p === 'blocking' ? 'high' : PRIORITY_RANK[p] !== undefined ? p : 'medium';
}

const quoteList = (quotes) => {
  const parts = quotes.map((q) => `"${q}"`);
  return parts.length <= 2 ? parts.join(' and ') : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
};

/**
 * Builds at most ONE client question per decision. A vague word and a missing decision on the
 * same topic become a single question that names the vague word(s) and asks for the decision.
 */
export function buildClientQuestions(validatedItems, decisions) {
  const decisionByKey = new Map(decisions.map((d) => [d.key, d]));
  const confirmedItems = validatedItems.filter((it) => it.label === 'Confirmed');
  const askUsersRoles = deliverableSuggestsLogins(confirmedItems, decisionByKey);

  // Vague (Unclear) quotes grouped by decision, in order of appearance, without duplicates.
  const vagueByDecision = new Map();
  for (const it of validatedItems) {
    if (it.label !== 'Unclear' || !it.decisionKey || !it.quote) continue;
    if (!vagueByDecision.has(it.decisionKey)) vagueByDecision.set(it.decisionKey, []);
    const group = vagueByDecision.get(it.decisionKey);
    if (!group.some((g) => g.quote.toLowerCase() === it.quote.toLowerCase())) group.push(it);
  }

  const questions = [];
  const coveredDecisions = new Set();

  decisions.forEach((dec) => {
    const vague = vagueByDecision.get(dec.key) || [];
    const isMissing = dec.status !== 'Confirmed';
    if (!isMissing && vague.length === 0) return;
    coveredDecisions.add(dec.key);
    if (dec.key === 'usersRoles' && !askUsersRoles) return;

    const quotes = vague.map((v) => v.quote);
    let ask = isMissing ? dec.missingQuestion : vague[0].question;
    if (isMissing) {
      // Words with a second meaning (e.g. "fast" = launch date AND page-load speed) add a follow-up.
      const followUps = [...new Set(vague.map((v) => vagueRuleForItem(v)?.mergedFollowUp).filter(Boolean))];
      if (followUps.length > 0) ask = `${ask} ${followUps.join(' ')}`;
    }
    const question = quotes.length > 0 ? `You mentioned ${quoteList(quotes)}. ${ask}` : ask;

    questions.push({
      id: `q-${dec.key}`,
      question,
      priority: questionPriorityFor(dec.key),
      label: quotes.length > 0 ? 'Unclear' : 'Missing',
      quote: quotes[0] || '',
      quotes,
      decisionKey: dec.key,
    });
  });

  // Remaining questions (e.g. rejected AI proposals) — still at most one per decision.
  const seenText = new Set(questions.map((q) => q.question.toLowerCase()));
  for (const item of validatedItems) {
    if (item.label !== 'Unclear' && item.label !== 'Missing') continue;
    if (!item.question || !item.question.trim()) continue;
    if (item.decisionKey && coveredDecisions.has(item.decisionKey)) continue;
    const textKey = item.question.toLowerCase();
    if (seenText.has(textKey)) continue;
    seenText.add(textKey);
    if (item.decisionKey) coveredDecisions.add(item.decisionKey);
    questions.push({
      id: `q-${item.id}`,
      question: item.question,
      priority: questionPriorityFor(item.decisionKey, item.priority),
      label: item.label,
      quote: item.quote || '',
      quotes: item.quote ? [item.quote] : [],
      decisionKey: item.decisionKey || null,
    });
  }

  // Stable sort: priority first, then the fixed decision order.
  return questions
    .map((q, idx) => ({ q, idx }))
    .sort((a, b) => {
      const rankA = PRIORITY_RANK[a.q.priority] ?? PRIORITY_RANK.medium;
      const rankB = PRIORITY_RANK[b.q.priority] ?? PRIORITY_RANK.medium;
      return rankA !== rankB ? rankA - rankB : a.idx - b.idx;
    })
    .map(({ q }) => q);
}

/**
 * Builds the editable Draft Brief, Deliverables Checklist, and Prioritized Client Questions
 * strictly from CONFIRMED details. Every unresolved field defaults to "To be confirmed".
 */
export function buildBriefOutputs(validatedItems, decisions) {
  const confirmedItems = validatedItems.filter((it) => it.label === 'Confirmed');
  const decisionByKey = new Map(decisions.map((d) => [d.key, d]));

  const confirmedValue = (key) => {
    const dec = decisionByKey.get(key);
    if (dec && dec.status === 'Confirmed' && dec.quote) {
      return dec.quote;
    }
    // Check if an AI or extra verified Confirmed item resolves this decisionKey
    const extra = confirmedItems.filter((it) => it.decisionKey === key && it.quote);
    if (extra.length > 0 && key !== 'featureList') {
      return extra.map((e) => e.quote).join('; ');
    }
    return 'To be confirmed';
  };

  const confirmedFeatureItems = confirmedItems.filter(
    (it) => it.category === 'feature' || it.decisionKey === 'featureList'
  );

  const constraintAndRespItems = confirmedItems.filter(
    (it) => it.category === 'constraint' || it.category === 'responsibility'
  );

  const deliverableQuote = confirmedValue('deliverable');
  const platformQuote = confirmedValue('platform');

  const all12Confirmed =
    decisions.length > 0 && decisions.every((d) => d.status === 'Confirmed');

  const briefFields = [
    {
      key: 'deliverable',
      label: 'Deliverable',
      value: deliverableQuote,
      confirmed: deliverableQuote !== 'To be confirmed',
    },
    {
      key: 'platform',
      label: 'Target Platform',
      value: platformQuote,
      confirmed: platformQuote !== 'To be confirmed',
    },
    {
      key: 'pageCount',
      label: 'Pages / Screens',
      value: confirmedValue('pageCount'),
      confirmed: confirmedValue('pageCount') !== 'To be confirmed',
    },
    {
      key: 'featureList',
      label: 'Confirmed Features',
      value:
        decisionByKey.get('featureList')?.status === 'Confirmed' && confirmedFeatureItems.length > 0
          ? confirmedFeatureItems.map((f) => f.quote).join(', ')
          : 'To be confirmed',
      confirmed: confirmedFeatureItems.length > 0 && decisionByKey.get('featureList')?.status === 'Confirmed',
    },
    {
      key: 'deadline',
      label: 'Deadline / Timeline',
      value: confirmedValue('deadline'),
      confirmed: confirmedValue('deadline') !== 'To be confirmed',
    },
    {
      key: 'budget',
      label: 'Budget',
      value: confirmedValue('budget'),
      confirmed: confirmedValue('budget') !== 'To be confirmed',
    },
    {
      key: 'contentSupply',
      label: 'Who Supplies Content (Text, Images, Logo)',
      value: confirmedValue('contentSupply'),
      confirmed: confirmedValue('contentSupply') !== 'To be confirmed',
    },
    {
      key: 'designStyle',
      label: 'Design Style',
      value: confirmedValue('designStyle'),
      confirmed: confirmedValue('designStyle') !== 'To be confirmed',
    },
    {
      key: 'hostingDomain',
      label: 'Hosting & Domain',
      value: confirmedValue('hostingDomain'),
      confirmed: confirmedValue('hostingDomain') !== 'To be confirmed',
    },
    {
      key: 'usersRoles',
      label: 'Users & Roles',
      value: confirmedValue('usersRoles'),
      confirmed: confirmedValue('usersRoles') !== 'To be confirmed',
    },
    {
      key: 'definitionOfDone',
      label: 'Definition of Done',
      value: confirmedValue('definitionOfDone'),
      confirmed: confirmedValue('definitionOfDone') !== 'To be confirmed',
    },
    {
      key: 'revisions',
      label: 'Number of Revisions',
      value: confirmedValue('revisions'),
      confirmed: confirmedValue('revisions') !== 'To be confirmed',
    },
    {
      key: 'constraints',
      label: 'Confirmed Constraints & Responsibilities',
      value:
        constraintAndRespItems.length > 0
          ? constraintAndRespItems.map((c) => c.quote).join('; ')
          : all12Confirmed
            ? 'None stated'
            : 'To be confirmed',
      confirmed: constraintAndRespItems.length > 0 || all12Confirmed,
    },
  ];

  // Deliverables checklist: strictly from CONFIRMED details only
  const checklist = [];
  const seenChecklist = new Set();

  for (const item of confirmedItems) {
    if (
      item.category === 'deliverable' ||
      item.decisionKey === 'deliverable' ||
      item.category === 'feature' ||
      item.decisionKey === 'featureList' ||
      item.decisionKey === 'pageCount' ||
      item.decisionKey === 'definitionOfDone'
    ) {
      const text = item.quote ? `${item.title}` : item.title;
      const key = text.toLowerCase();
      if (!seenChecklist.has(key)) {
        seenChecklist.add(key);
        checklist.push({
          id: `chk-${item.id}`,
          text,
          quote: item.quote,
          done: false,
        });
      }
    }
  }

  // Prioritized client questions: one per decision, high priority first
  const questions = buildClientQuestions(validatedItems, decisions);

  return {
    briefFields,
    checklist,
    questions,
  };
}

export function formatBriefAsText(briefFields) {
  const lines = ['PROJECT BRIEF (Confirmed Details Only)', '===================================='];
  for (const field of briefFields) {
    lines.push(`${field.label}: ${field.value}`);
  }
  return lines.join('\n');
}

export function formatChecklistAsText(checklist) {
  if (!checklist.length) {
    return 'DELIVERABLES CHECKLIST\n======================\nNo confirmed deliverables yet — confirm scope with the client first.';
  }
  const lines = ['DELIVERABLES CHECKLIST (Confirmed Only)', '======================================='];
  for (const item of checklist) {
    lines.push(`[${item.done ? 'x' : ' '}] ${item.text}${item.quote ? ` (Quote: "${item.quote}")` : ''}`);
  }
  return lines.join('\n');
}

/**
 * Quotes a question refers to (older saved briefs carry only `quote`).
 */
export function questionQuotes(q) {
  if (Array.isArray(q?.quotes) && q.quotes.length > 0) return q.quotes.filter(Boolean);
  return q?.quote ? [q.quote] : [];
}

export function formatQuestionsAsText(questions) {
  if (!questions.length) {
    return 'CLIENT QUESTIONS\n================\nNo open questions for the client.';
  }
  const lines = ['PRIORITIZED CLIENT QUESTIONS', '============================'];
  questions.forEach((q, idx) => {
    const tag = String(q.priority || 'medium').toUpperCase();
    const refQuotes = questionQuotes(q);
    const ref = refQuotes.length > 0 ? ` [re: ${refQuotes.map((r) => `"${r}"`).join(', ')}]` : '';
    lines.push(`${idx + 1}. [${tag}] ${q.question}${ref}`);
  });
  return lines.join('\n');
}
