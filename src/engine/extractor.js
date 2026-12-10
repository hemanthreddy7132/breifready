import { VAGUE_TERMS } from '../data/vagueWords.js';
import { FIXED_DECISIONS } from '../data/decisionList.js';
import { normalizeInputText } from './sanitize.js';
import { validateItems } from './validator.js';

/**
 * Splits text into sentence/clause spans with exact character offsets so every
 * quote can be sliced verbatim from the original string.
 */
function splitIntoClauses(text) {
  const clauses = [];
  const regex = /[^.!?\n;]+(?:\.(?!\s|$)[^.!?\n;]*)*[.!?\n;]?/g;
  let match;
  while ((match = regex.exec(text)) !== null) {
    const raw = match[0];
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const leadingSpaces = raw.indexOf(trimmed);
    const start = match.index + leadingSpaces;
    const end = start + trimmed.length;
    clauses.push({ text: trimmed, start, end });
  }
  return clauses;
}

function findFirstMatch(text, regex) {
  const flags = regex.flags.includes('g') ? regex.flags : `${regex.flags}g`;
  const re = new RegExp(regex.source, flags);
  const m = re.exec(text);
  return m ? { quote: m[0], index: m.index } : null;
}

function findAllMatches(text, regex) {
  const flags = regex.flags.includes('g') ? regex.flags : `${regex.flags}g`;
  const re = new RegExp(regex.source, flags);
  const results = [];
  let m;
  while ((m = re.exec(text)) !== null) {
    results.push({ quote: m[0], index: m.index });
    if (m[0].length === 0) re.lastIndex += 1;
  }
  return results;
}

/**
 * Pattern library for concrete facts mapped to the 12 fixed decisions.
 * Every matcher extracts an exact substring from the user's text.
 */
const DECISION_EXTRACTORS = {
  deliverable: (text) => {
    const match = findFirstMatch(
      text,
      /\b(?:e-?commerce\s+(?:store|site|website)|online\s+store|payment\s+app(?:lication)?|mobile\s+app(?:lication)?|web\s+app(?:lication)?|analytics\s+dashboard|admin\s+dashboard|admin\s+panel|landing\s+page|marketing\s+(?:site|website)|portfolio\s+(?:site|website)|company\s+(?:site|website)|WordPress\s+site|Shopify\s+(?:store|site)|Webflow\s+site|SaaS\s+portal|website\s+redesign|website|web\s+portal|dashboard|iOS\s+app|Android\s+app|REST\s+API|redesign)\b/i
    );
    if (!match) return null;
    return {
      quote: match.quote,
      title: `Deliverable: ${match.quote}`,
      note: 'Explicitly requested deliverable stated by the client.',
    };
  },

  platform: (text) => {
    const specificPatterns = [
      /\b(?:Flutter|React\s+Native)\s+for\s+(?:iOS\s+and\s+Android|Android\s+and\s+iOS)\b/i,
      /\b(?:iOS\s+and\s+Android|Android\s+and\s+iOS)\b/i,
      /\b(?:React\s+Native|Next\.js|Vue(?:\.js)?|React(?:\.js)?|Shopify|WordPress|WooCommerce|Webflow|Flutter)\b/i,
      /\b(?:cross-platform(?:\s+[^(.;\n]+)?|responsive\s+web|web\s+browser|browser-based|desktop\s+app|macOS|Windows|iOS|Android)\b/i,
      /\bweb\s+app(?:lication)?\b/i,
    ];

    for (const pat of specificPatterns) {
      const m = findFirstMatch(text, pat);
      if (m) {
        return {
          quote: m.quote.trim(),
          title: `Platform: ${m.quote.trim()}`,
          note: 'Target platform or technology explicitly mentioned.',
        };
      }
    }
    return null;
  },

  pageCount: (text) => {
    // Pattern 1: Explicit count with optional named list, ignoring tentative modifiers (maybe, around, roughly, approx)
    const countRe =
      /\b(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|single)\s+(?:pages?|screens?|views?)(?:\s*:\s*[^.\n;]+)?/gi;
    const tentativePrefixRe = /\b(?:maybe|around|roughly|approx(?:imately)?|about)\s*$/i;
    let m;
    while ((m = countRe.exec(text)) !== null) {
      const before = text.slice(Math.max(0, m.index - 24), m.index);
      if (tentativePrefixRe.test(before)) {
        continue;
      }
      return {
        quote: m[0],
        title: `Pages / screens: ${m[0]}`,
        note: 'Explicit page or screen count specified.',
      };
    }

    // Pattern 2: Named list after "pages:" or "screens:"
    const namedList = findFirstMatch(
      text,
      /\b(?:pages|screens|views)\s*:\s*[^.\n;]+/i
    );
    if (namedList) {
      return {
        quote: namedList.quote,
        title: `Pages / screens: ${namedList.quote}`,
        note: 'Explicit list of pages or screens specified.',
      };
    }

    return null;
  },

  featureList: (text) => {
    const featurePatterns = [
      /\bcontact\s+form\b/i,
      /\bshopping\s+cart\b/i,
      /\bStripe\s+(?:checkout|payouts?|payments?|Connect)\b/i,
      /\bPayPal\b/i,
      /\bdiscount\s+codes?\b/i,
      /\bpromo\s+codes?\b/i,
      /\bwallet\s+transfers?\b/i,
      /\bKYC\s+identity\s+verification\b/i,
      /\bKYC\b/i,
      /\b(?:web\s+)?admin\s+(?:panel|dashboard|view)\b/i,
      /\bCSV\s+export\b/i,
      /\bPDF\s+export\b/i,
      /\brole-based\s+access\s+control\b/i,
      /\bRBAC\b/i,
      /\bSSO\s+login\b/i,
      /\b2FA\b/i,
      /\btwo-factor\s+authentication\b/i,
      /\bpush\s+notifications?\b/i,
      /\bbooking\s+calendar\b/i,
      /\bnewsletter\s+signup\b/i,
      /\bsearch\s+(?:bar|filter(?:ing)?|functionality)\b/i,
      /\binventory\s+management\b/i,
      /\buser\s+(?:login|authentication|accounts?|registration)\b/i,
      /\bcheckout\b/i,
    ];

    const matches = [];
    const seenLower = new Set();

    for (const pat of featurePatterns) {
      for (const m of findAllMatches(text, pat)) {
        const key = m.quote.toLowerCase();
        if (!seenLower.has(key)) {
          seenLower.add(key);
          matches.push(m);
        }
      }
    }

    return matches;
  },

  deadline: (text) => {
    const months =
      '(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)';
    const patterns = [
      new RegExp(`\\b(?:by|before|deadline\\s+is|launch\\s+(?:date\\s+)?is|due\\s+(?:on|by)?)\\s+${months}\\s+\\d{1,2}(?:st|nd|rd|th)?(?:,\\s*\\d{4})?`, 'i'),
      new RegExp(`\\b${months}\\s+\\d{1,2}(?:st|nd|rd|th)?,\\s*\\d{4}\\b`, 'i'),
      new RegExp(`\\b\\d{1,2}\\s+${months}\\s+\\d{4}\\b`, 'i'),
      /\b20\d{2}-\d{2}-\d{2}\b/,
      /\b\d{1,2}\/\d{1,2}\/20\d{2}\b/,
      /\b(?:within|in)\s+\d+\s+(?:days?|weeks?|months?)\b/i,
      /\bQ[1-4]\s+20\d{2}\b/i,
      new RegExp(`\\b(?:end\\s+of|early|mid[- ])\\s*${months}(?:\\s+20\\d{2})?\\b`, 'i'),
    ];

    for (const pat of patterns) {
      const m = findFirstMatch(text, pat);
      if (m) {
        return {
          quote: m.quote,
          title: `Deadline: ${m.quote}`,
          note: 'Concrete date or fixed timeframe stated.',
        };
      }
    }
    return null;
  },

  budget: (text) => {
    const patterns = [
      /(?:budget\s+(?:is|of|:)\s*)?(?:[$€£₹]|(?:USD|EUR|GBP|INR)\s*)\s*\d[\d,]*(?:\.\d{1,2})?(?:\s*[kK])?(?:\s*(?:-|to|–)\s*(?:[$€£₹]|(?:USD|EUR|GBP|INR)\s*)?\s*\d[\d,]*(?:\.\d{1,2})?(?:\s*[kK])?)?(?:\s*\/\s*(?:hr|hour|month))?/i,
      /\b\d[\d,]*(?:\.\d{1,2})?\s*[kK]?\s*(?:USD|EUR|GBP|INR|dollars)\b/i,
      /\bbudget\s+(?:is|of|:)\s*[$€£₹]?\d[\d,]*(?:\s*[kK])?/i,
    ];

    for (const pat of patterns) {
      const m = findFirstMatch(text, pat);
      if (m) {
        return {
          quote: m.quote.trim(),
          title: `Budget: ${m.quote.trim()}`,
          note: 'Explicit monetary budget or rate stated.',
        };
      }
    }
    return null;
  },

  contentSupply: (text) => {
    const clauses = splitIntoClauses(text);
    const contentPat =
      /\b(?:copy|text(?:\s+copy)?|images?|photos?|photography|icons?|logo|brand\s+assets?|content)\b/i;
    const ownerPat =
      /\b(?:(?:we|I)\s+(?:will|'ll)\s+(?:supply|provide|send|deliver|share|upload)|client\s+(?:will\s+)?(?:supply|supplies|provide|provides)|you\s+(?:guys\s+)?(?:will\s+)?(?:write|create|supply|provide|draft)|we\s+already\s+have|need\s+you\s+to\s+(?:write|create|provide)|supplied\s+by\s+client|we\s+provide)\b/i;

    for (const clause of clauses) {
      if (contentPat.test(clause.text) && ownerPat.test(clause.text)) {
        // Narrow to sub-clause if semicolon or sentence is long
        const sub = clause.text.split(';').find((s) => contentPat.test(s) && ownerPat.test(s)) || clause.text;
        const quote = sub.trim();
        return {
          quote,
          title: 'Content supply responsibility specified',
          note: 'Explicit ownership of text, images, or logo is stated.',
        };
      }
    }
    return null;
  },

  designStyle: (text) => {
    const patterns = [
      /\bfollow\s+(?:our\s+)?(?:attached\s+)?Figma(?:\s+[^.;\n]+)?/i,
      /\bFigma\s+(?:file|design\s+system|mockups?|wireframes?)\b/i,
      /\bbrand\s+(?:guidelines|book|style\s+guide)(?:\s+attached)?\b/i,
      /\bstyle\s+guide\b/i,
      /\bwireframes?\s+(?:are\s+)?provided\b/i,
      /\bmatch\s+(?:our\s+)?existing\s+[^.;\n]+/i,
      /\bcolor\s+palette\s*:\s*[^.;\n]+/i,
      /#[0-9a-fA-F]{6}\b/,
    ];

    for (const pat of patterns) {
      const m = findFirstMatch(text, pat);
      if (m) {
        return {
          quote: m.quote.trim(),
          title: `Design direction: ${m.quote.trim()}`,
          note: 'Concrete design artifact or specification referenced.',
        };
      }
    }
    return null;
  },

  hostingDomain: (text) => {
    const clauses = splitIntoClauses(text);
    const hostingPat =
      /\b(?:Vercel|Netlify|AWS|Cloudflare(?:\s+Pages)?|DigitalOcean|Heroku|GoDaddy|Namecheap|hosting|domain(?:\s+name)?)\b/i;
    for (const clause of clauses) {
      if (hostingPat.test(clause.text)) {
        const m = clause.text.match(
          /\b(?:host(?:ing)?\s+on\s+(?:[^\n;.]|\.(?!\s|$))+|we\s+own\s+(?:our\s+)?(?:AWS|Vercel|Netlify|domain)(?:[^\n;.]|\.(?!\s|$))*|(?:domain|hosting)\s+(?:is|on|with|at)\s+(?:[^\n;.]|\.(?!\s|$))+|(?:deploy|host)\s+(?:on|to)\s+(?:our\s+)?(?:Vercel|Netlify|AWS|Cloudflare(?:\s+Pages)?|DigitalOcean|Heroku)(?:[^\n;.]|\.(?!\s|$))*)/i
        );
        const quote = (m ? m[0] : clause.text).trim().replace(/[.]+$/, '');
        return {
          quote,
          title: 'Hosting & domain specified',
          note: 'Hosting environment or domain ownership explicitly stated.',
        };
      }
    }
    return null;
  },

  usersRoles: (text) => {
    const patterns = [
      /\busers\s+and\s+roles\s*:\s*[^.\n;]+/i,
      /\busers\s+include\s+[^.\n;]+/i,
      /\broles\s*:\s*[^.\n;]+/i,
      /\b(?:public\s+(?:visitors|users)\s+only|no\s+(?:user\s+)?accounts?\s+(?:needed|required)|no\s+login\s+required)\b/i,
      /\b(?:customers\s+and\s+(?:compliance\s+)?admins?|Admin,\s*Analyst,\s*and\s+Viewer|admin\s+and\s+(?:end\s+)?users?)\b/i,
    ];
    for (const pat of patterns) {
      const m = findFirstMatch(text, pat);
      if (m) {
        return {
          quote: m.quote.trim(),
          title: `Users & roles: ${m.quote.trim()}`,
          note: 'Explicit user types or access roles defined.',
        };
      }
    }
    return null;
  },

  definitionOfDone: (text) => {
    const patterns = [
      /\bdefinition\s+of\s+done\s*:\s*[^.\n;]+/i,
      /\bacceptance\s+criteria\s*:\s*[^.\n;]+/i,
      /\b(?:done|complete(?:d)?)\s+when\s+[^.\n;]+/i,
      /\bdeployed\s+to\s+production\s+with\s+[^.\n;]+/i,
      /\bhandover\s+documentation\b/i,
      /\btested\s+in\s+sandbox\b/i,
      /\bLighthouse\s+score\s*[>≥]\s*\d+/i,
    ];
    for (const pat of patterns) {
      const m = findFirstMatch(text, pat);
      if (m) {
        return {
          quote: m.quote.trim(),
          title: 'Definition of done stated',
          note: 'Explicit acceptance or handover criteria provided.',
        };
      }
    }
    return null;
  },

  revisions: (text) => {
    const patterns = [
      /\b(?:includes?\s+|up\s+to\s+)?(?:\d+|one|two|three|four|five|no|unlimited)\s+(?:rounds?\s+of\s+)?revisions?(?:\s+rounds?)?\b/i,
      /\b\d+\s+revision\s+rounds?\b/i,
    ];
    for (const pat of patterns) {
      const m = findFirstMatch(text, pat);
      if (m) {
        return {
          quote: m.quote.trim(),
          title: `Revisions: ${m.quote.trim()}`,
          note: 'Explicit revision limit stated.',
        };
      }
    }
    return null;
  },
};

/**
 * Extracts additional explicit constraints, dates, and responsibilities not already
 * covered by the 12 fixed decisions.
 */
function extractExtraFacts(text, alreadyQuotedLower) {
  const extras = [];
  const clauses = splitIntoClauses(text);

  const constraintPatterns = [
    /\bmust\s+(?:comply\s+with|support|be\s+accessible|meet)\s+[^.\n;]+/i,
    /\bWCAG\s+2\.\d\s*(?:A{1,3})?\b/i,
    /\bGDPR\s+complian(?:t|ce)\b/i,
    /\bno\s+third-party\s+(?:cookies|trackers)\b/i,
    /\bEnglish\s+and\s+(?:Spanish|French|German|Arabic)\b/i,
  ];

  const responsibilityPatterns = [
    /\b(?:we|client|our\s+team|your\s+team|you)\s+will\s+(?:handle|manage|set\s+up|configure|own|maintain)\s+[^.\n;]+/i,
  ];

  let idx = 0;
  for (const clause of clauses) {
    for (const pat of constraintPatterns) {
      const m = clause.text.match(pat);
      if (m && !alreadyQuotedLower.has(m[0].toLowerCase())) {
        alreadyQuotedLower.add(m[0].toLowerCase());
        extras.push({
          id: `extra-constraint-${idx++}`,
          label: 'Confirmed',
          title: `Constraint: ${m[0]}`,
          quote: m[0],
          note: 'Explicit technical or compliance constraint stated by the client.',
          question: '',
          priority: 'medium',
          category: 'constraint',
          decisionKey: null,
          source: 'rules',
        });
      }
    }

    for (const pat of responsibilityPatterns) {
      const m = clause.text.match(pat);
      if (m && !alreadyQuotedLower.has(m[0].toLowerCase())) {
        // Avoid duplicating contentSupply or hostingDomain if exact same phrase
        const lower = m[0].toLowerCase();
        const overlapsExisting = Array.from(alreadyQuotedLower).some(
          (q) => q.includes(lower) || lower.includes(q)
        );
        if (!overlapsExisting) {
          alreadyQuotedLower.add(lower);
          extras.push({
            id: `extra-resp-${idx++}`,
            label: 'Confirmed',
            title: `Responsibility: ${m[0]}`,
            quote: m[0],
            note: 'Explicit division of responsibility stated in the request.',
            question: '',
            priority: 'high',
            category: 'responsibility',
            decisionKey: null,
            source: 'rules',
          });
        }
      }
    }
  }

  return extras;
}

/**
 * Main deterministic analysis entry point.
 * Returns validated items, 12-item fixed decision statuses, and validator stats.
 */
export function analyzeRequest(rawInput) {
  const text = normalizeInputText(rawInput);

  if (!text.trim()) {
    const emptyDecisions = FIXED_DECISIONS.map((d) => ({
      ...d,
      status: 'Missing',
      quote: '',
      note: d.missingNote,
      question: d.missingQuestion,
      relatedUnclearQuotes: [],
    }));
    return {
      rawText: text,
      items: [],
      decisions: emptyDecisions,
      validatorStats: {
        verifiedQuotes: 0,
        totalAttemptedQuotes: 0,
        failedQuotes: 0,
        label: '0 of 0 quotes verified',
      },
      isEmpty: true,
    };
  }

  const candidateItems = [];
  const quotedLower = new Set();

  // 1. Flag all vague terms as Unclear
  const unclearByDecision = new Map();
  let vagueIdx = 0;

  for (const rule of VAGUE_TERMS) {
    const matches = findAllMatches(text, rule.pattern);
    for (const m of matches) {
      const qLower = m.quote.toLowerCase();
      // Avoid duplicate Unclear cards for the exact same word appearing multiple times; keep first exact match
      if (quotedLower.has(`unclear:${qLower}`)) continue;
      quotedLower.add(`unclear:${qLower}`);

      const item = {
        id: `${rule.id}-${vagueIdx++}`,
        label: 'Unclear',
        title: rule.title,
        quote: m.quote,
        note: rule.note,
        question: rule.question,
        priority: rule.priority,
        category: 'vague',
        decisionKey: rule.relatedDecision || null,
        source: 'rules',
      };
      candidateItems.push(item);

      if (rule.relatedDecision) {
        if (!unclearByDecision.has(rule.relatedDecision)) {
          unclearByDecision.set(rule.relatedDecision, []);
        }
        unclearByDecision.get(rule.relatedDecision).push(m.quote);
      }
    }
  }

  const hasOpenEndedFeatureMarker = (unclearByDecision.get('featureList') || []).some((q) =>
    /^(?:etc\.?|and more|and stuff|things like that|something like|like\s+)/i.test(q)
  );

  // 2. Evaluate each of the 12 fixed decisions
  const decisionOutcomeMap = new Map();
  const confirmedQuotesLower = new Set();

  for (const decision of FIXED_DECISIONS) {
    if (decision.key === 'featureList') {
      const featureMatches = DECISION_EXTRACTORS.featureList(text);
      featureMatches.forEach((fm, i) => {
        confirmedQuotesLower.add(fm.quote.toLowerCase());
        candidateItems.push({
          id: `feature-${i}`,
          label: 'Confirmed',
          title: `Feature: ${fm.quote}`,
          quote: fm.quote,
          note: 'Explicit functional feature requested by the client.',
          question: '',
          priority: 'blocking',
          category: 'feature',
          decisionKey: 'featureList',
          source: 'rules',
        });
      });

      if (featureMatches.length > 0 && !hasOpenEndedFeatureMarker) {
        decisionOutcomeMap.set('featureList', {
          ...decision,
          status: 'Confirmed',
          quote: featureMatches.map((f) => f.quote).join(', '),
          quotes: featureMatches.map((f) => f.quote),
          note: `${featureMatches.length} concrete feature${featureMatches.length === 1 ? '' : 's'} explicitly listed.`,
          question: '',
          relatedUnclearQuotes: unclearByDecision.get('featureList') || [],
        });
      } else {
        const partialNote =
          featureMatches.length > 0 && hasOpenEndedFeatureMarker
            ? `Partial feature(s) named (${featureMatches.map((f) => `"${f.quote}"`).join(', ')}), but open-ended wording leaves the full feature list unsettled.`
            : decision.missingNote;
        decisionOutcomeMap.set('featureList', {
          ...decision,
          status: 'Missing',
          quote: '',
          quotes: featureMatches.map((f) => f.quote),
          note: partialNote,
          question: decision.missingQuestion,
          relatedUnclearQuotes: unclearByDecision.get('featureList') || [],
        });
        if (featureMatches.length === 0) {
          candidateItems.push({
            id: `missing-${decision.key}`,
            label: 'Missing',
            title: `Missing: ${decision.title}`,
            quote: '',
            note: decision.missingNote,
            question: decision.missingQuestion,
            priority: decision.priority,
            category: 'decision',
            decisionKey: decision.key,
            source: 'rules',
          });
        }
      }
      continue;
    }

    const extractorFn = DECISION_EXTRACTORS[decision.key];
    const result = extractorFn ? extractorFn(text) : null;

    if (result && result.quote) {
      confirmedQuotesLower.add(result.quote.toLowerCase());
      candidateItems.push({
        id: `confirmed-${decision.key}`,
        label: 'Confirmed',
        title: result.title,
        quote: result.quote,
        note: result.note,
        question: '',
        priority: decision.priority,
        category: decision.key,
        decisionKey: decision.key,
        source: 'rules',
      });

      decisionOutcomeMap.set(decision.key, {
        ...decision,
        status: 'Confirmed',
        quote: result.quote,
        note: result.note,
        question: '',
        relatedUnclearQuotes: unclearByDecision.get(decision.key) || [],
      });
    } else {
      const vagueQuotes = unclearByDecision.get(decision.key) || [];
      const note =
        vagueQuotes.length > 0
          ? `${decision.missingNote} Only vague phrase(s) found: ${vagueQuotes.map((q) => `"${q}"`).join(', ')}.`
          : decision.missingNote;

      decisionOutcomeMap.set(decision.key, {
        ...decision,
        status: 'Missing',
        quote: '',
        note,
        question: decision.missingQuestion,
        relatedUnclearQuotes: vagueQuotes,
      });

      candidateItems.push({
        id: `missing-${decision.key}`,
        label: 'Missing',
        title: `Missing: ${decision.title}`,
        quote: '',
        note,
        question: decision.missingQuestion,
        priority: decision.priority,
        category: 'decision',
        decisionKey: decision.key,
        source: 'rules',
      });
    }
  }

  // 3. Extract any additional explicit constraints or responsibilities
  const extraItems = extractExtraFacts(text, confirmedQuotesLower);
  candidateItems.push(...extraItems);

  // 4. Pass all items through the grounding validator
  const { items: validatedItems, stats } = validateItems(text, candidateItems);

  // Sync decision list if validator downgraded any decision item
  const finalDecisions = FIXED_DECISIONS.map((d) => {
    const outcome = decisionOutcomeMap.get(d.key);
    if (outcome.status === 'Confirmed' && d.key !== 'featureList') {
      const matchingItem = validatedItems.find(
        (it) => it.id === `confirmed-${d.key}` && it.source === 'rules'
      );
      if (!matchingItem || matchingItem.label !== 'Confirmed') {
        return {
          ...outcome,
          status: 'Missing',
          quote: '',
          note: matchingItem?.note || d.missingNote,
          question: d.missingQuestion,
        };
      }
    }
    return outcome;
  });

  return {
    rawText: text,
    items: validatedItems,
    decisions: finalDecisions,
    validatorStats: stats,
    isEmpty: false,
  };
}
