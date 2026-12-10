const PRIORITY_RANK = {
  blocking: 0,
  high: 1,
  medium: 2,
  low: 3,
};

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

  // Prioritized client questions: blocking first, deduplicated
  const questionMap = new Map();
  for (const item of validatedItems) {
    if (item.label !== 'Unclear' && item.label !== 'Missing') continue;
    if (!item.question || !item.question.trim()) continue;

    const dedupeKey = item.decisionKey
      ? `${item.label === 'Unclear' ? 'unclear' : 'missing'}:${item.decisionKey}:${item.question}`
      : item.question.toLowerCase();

    if (!questionMap.has(dedupeKey)) {
      questionMap.set(dedupeKey, {
        id: `q-${item.id}`,
        question: item.question,
        priority: item.priority || 'medium',
        label: item.label,
        quote: item.quote || '',
        decisionKey: item.decisionKey || null,
      });
    }
  }

  const questions = Array.from(questionMap.values()).sort((a, b) => {
    const rankA = PRIORITY_RANK[a.priority] ?? 2;
    const rankB = PRIORITY_RANK[b.priority] ?? 2;
    if (rankA !== rankB) return rankA - rankB;
    // Unclear items with direct quotes first within same priority
    if (a.label !== b.label) return a.label === 'Unclear' ? -1 : 1;
    return 0;
  });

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

export function formatQuestionsAsText(questions) {
  if (!questions.length) {
    return 'CLIENT QUESTIONS\n================\nNo open questions — all 12 decisions are confirmed.';
  }
  const lines = ['PRIORITIZED CLIENT QUESTIONS', '============================'];
  questions.forEach((q, idx) => {
    const tag = q.priority.toUpperCase();
    const ref = q.quote ? ` [re: "${q.quote}"]` : '';
    lines.push(`${idx + 1}. [${tag}] ${q.question}${ref}`);
  });
  return lines.join('\n');
}
