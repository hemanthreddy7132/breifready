import { VAGUE_TERMS } from '../data/vagueWords.js';
import { FIXED_DECISIONS } from '../data/decisionList.js';
import { normalizeInputText } from './sanitize.js';
import { validateItems } from './validator.js';
import { checkMatchContext } from './contextGuard.js';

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

/**
 * Returns true when a match is settled (not hedged, negated or asked). Unsettled matches are
 * recorded on ctx.rejected so the caller can turn them into Unclear items. Without a ctx every
 * match is accepted (used by the vague-term and extra-fact scanners).
 */
function acceptMatch(text, start, end, ctx) {
  if (!ctx) return true;
  const verdict = checkMatchContext(text, start, end, ctx.key);
  if (verdict.ok) return true;
  ctx.rejected.push({ key: ctx.key, reason: verdict.reason, start: Math.min(verdict.cueStart, start), end, matchStart: start });
  return false;
}

function findFirstMatch(text, regex, ctx = null) {
  const flags = regex.flags.includes('g') ? regex.flags : `${regex.flags}g`;
  const re = new RegExp(regex.source, flags);
  let m;
  while ((m = re.exec(text)) !== null) {
    if (m[0].length === 0) {
      re.lastIndex += 1;
      continue;
    }
    if (acceptMatch(text, m.index, m.index + m[0].length, ctx)) return { quote: m[0], index: m.index };
  }
  return null;
}

function findAllMatchesWithGroups(text, regex) {
  const flags = regex.flags.includes('g') ? regex.flags : `${regex.flags}g`;
  const re = new RegExp(regex.source, flags);
  const results = [];
  let m;
  while ((m = re.exec(text)) !== null) {
    results.push({ quote: m[0], index: m.index, group: m[1] });
    if (m[0].length === 0) re.lastIndex += 1;
  }
  return results;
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
 * Deliverable categories used when no named product type matched:
 * "app/store/site for our X", "<modifier> app" ("Fitness tracking app"), "custom Next.js store",
 * "one-page site", and finally a bare "site" / "app".
 */
function deliverableFallback(text, ctx) {
  const ordered = [
    /\b(?:app(?:lication)?|store|shop|site|website)\s+for\s+(?:our|my|a|the|an)\s+[\w-]+(?:\s+(?!and\b|with\b|to\b)[\w-]+)?/i,
    /\b(?:one|single)-page\s+(?:site|website)\b/i,
    /\b(?:custom|simple|small|new|basic)\s+(?:[\w.]+\s+)?(?:store|shop|app|site)\b/i,
  ];
  for (const re of ordered) {
    const m = findFirstMatch(text, re, ctx);
    if (m) return { quote: m.quote.trim(), index: m.index };
  }
  // "<modifier> <modifier> app": keep only the modifier words that are not stop words.
  // "app store(s)" names a store, not the app being built.
  const appRe = /\b((?:[A-Za-z][\w-]*\s+){1,2})app\b(?!\s+stores?\b)/gi;
  let m;
  while ((m = appRe.exec(text)) !== null) {
    const words = m[1].trim().split(/\s+/);
    while (words.length && STOP_WORDS.has(words[0].toLowerCase())) words.shift();
    if (!words.length || words.some((w) => STOP_WORDS.has(w.toLowerCase()))) continue;
    const quote = `${words.join(' ')} app`;
    const index = m.index + m[0].toLowerCase().indexOf(quote.toLowerCase());
    if (acceptMatch(text, index, index + quote.length, ctx)) return { quote: text.slice(index, index + quote.length), index };
  }
  const bare = findFirstMatch(text, /\b(?:site|webpage)\b/i, ctx);
  return bare ? { quote: bare.quote, index: bare.index } : null;
}

/** Nouns naming a type of app user (singular or plural). Used by the Users & roles rules. */
const USER_ROLE_NOUN =
  '(?:the\\s+)?(?:customers?|clients?|users?|admins?|administrators?|managers?|staff|employees?|drivers?|instructors?|students?|teachers?|patients?|doctors?|farmers?|buyers?|sellers?|vendors?|merchants?|members?|partners?|support(?:\\s+(?:team|agents?|staff))?|editors?|viewers?|guests?|freelancers?|parents?|moderators?|riders?|tenants?|landlords?|subscribers?|lab\\s+staff|compliance\\s+team)';

/** Verbs that describe something an app user does (a capability), used for features and roles. */
const CAPABILITY_VERB =
  '(?:track|manage|see|view|order|book|pay|refund|reset|update|edit|fetch|upload|download|export|import|approve|search|browse|compare|schedule|message|chat|rate|review|deposit|withdraw|transfer|reserve|register|subscribe|cancel|invite|assign|report)';

/** Nouns that name the thing being built. A feature phrase directly in front of one describes the deliverable. */
const PRODUCT_NOUN = '(?:app|apps|application|web|site|website|platform|dashboard|portal|system|software|store|shop|tool)';

/** Words that cannot start a modifier ("a", "our", "need", ...). */
const STOP_WORDS = new Set(
  'a an the and or with our my your their his her its for of to in on at by from some any no not this that these those need needs want wants like just also new simple small big good nice modern quick custom basic full we i you they it is are be will would should can could hi hello please pls build make create get have has both all each every either other same'.split(' ')
);

/**
 * Pattern library for concrete facts mapped to the 12 fixed decisions.
 * Every matcher extracts an exact substring from the user's text.
 */
const DECISION_EXTRACTORS = {
  deliverable: (text, ctx) => {
    const match = findFirstMatch(
      text,
      /\b(?:e-?commerce\s+(?:store|site|website)|online\s+store|payment\s+app(?:lication)?|mobile\s+app(?:lication)?|web\s+app(?:lication)?|analytics\s+dashboard|admin\s+dashboard|admin\s+panel|landing\s+page|marketing\s+(?:site|website)|portfolio\s+(?:site|website)|company\s+(?:site|website)|WordPress\s+site|Shopify\s+(?:store|site)|Webflow\s+site|SaaS\s+portal|website\s+redesign|website|web\s+portal|dashboard|iOS\s+app|Android\s+app|REST\s+API|redesign)\b/i,
      ctx
    );
    const found = match || deliverableFallback(text, ctx);
    if (!found) return null;
    return {
      quote: found.quote,
      index: found.index,
      title: `Deliverable: ${found.quote}`,
      note: 'Explicitly requested deliverable stated by the client.',
    };
  },

  platform: (text, ctx) => {
    const specificPatterns = [
      /\b(?:Flutter|React\s+Native)\s+for\s+(?:iOS\s+and\s+Android|Android\s+and\s+iOS)\b/i,
      /\b(?:iOS\s+and\s+Android|Android\s+and\s+iOS)\b/i,
      /\b(?:React\s+Native|Next\.js|Vue(?:\.js)?|React(?:\.js)?|Shopify|WordPress|WooCommerce|Webflow|Flutter)\b/i,
      /\b(?:cross-platform(?:\s+[^(.;\n]+)?|responsive\s+web|web\s+browser|browser-based|desktop\s+app|macOS|Windows|iOS|Android)\b/i,
      /\bweb\s+app(?:lication)?\b/i,
    ];

    for (const pat of specificPatterns) {
      const m = findFirstMatch(text, pat, ctx);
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

  pageCount: (text, ctx) => {
    // Pattern 1: Explicit count with optional named list, ignoring tentative modifiers (maybe, around, roughly, approx).
    // A digit may also be joined by a hyphen ("5-page website", "a 12-screen app").
    const countRe =
      /\b(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|single)(?:\s+|(?<=\d)-)(?:pages?|screens?|views?)\b(?:\s*:\s*[^.\n;]+)?/gi;
    const tentativePrefixRe = /\b(?:maybe|around|roughly|approx(?:imately)?|about)\s*$/i;
    let m;
    while ((m = countRe.exec(text)) !== null) {
      const before = text.slice(Math.max(0, m.index - 24), m.index);
      if (tentativePrefixRe.test(before)) {
        continue;
      }
      if (!acceptMatch(text, m.index, m.index + m[0].length, ctx)) continue;
      return {
        quote: m[0],
        title: `Pages / screens: ${m[0]}`,
        note: 'Explicit page or screen count specified.',
      };
    }

    // Pattern 1b: "one-page" / "single-page" means exactly one page.
    const onePage = findFirstMatch(text, /\b(?:one|single)-page\b/i, ctx);
    if (onePage) {
      return {
        quote: onePage.quote,
        title: `Pages / screens: ${onePage.quote}`,
        note: 'A single-page site was requested.',
      };
    }

    // Pattern 2: Named list after "pages:" or "screens:"
    const namedList = findFirstMatch(
      text,
      /\b(?:pages|screens|views)\s*:\s*[^.\n;]+/i,
      ctx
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

  featureList: (text, ctx) => {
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
      // "checkout" as a noun; "Customers checkout as guests" uses it as a verb (access model, not a feature).
      /(?<!\b(?:customers?|users?|buyers?|guests?|they|you|we)\s+)\bcheckout\b/i,
    ];

    // Category rules (overlapping matches are skipped):
    // 1. modifier + feature noun ("size filters", "payment gateway", "loyalty points"),
    //    unless it only describes the deliverable ("Fitness tracking app").
    // 2. a user role, or the product, followed by a capability verb phrase
    //    ("support can refund users", "dashboard to track warehouse stock").
    const R = USER_ROLE_NOUN;
    const categoryPatterns = [
      new RegExp(`\\b[A-Za-z][\\w-]*\\s+(?:filters?|button|gateway|balance|points|reservations?|booking|bookings|schedules?|timetables?|tracking|chat|messaging|reviews|ratings|reminders|program)\\b(?!\\s+${PRODUCT_NOUN}\\b)`, 'i'),
      /\b(?:wishlists?|live\s+chat|subscriptions?)\b/i,
      new RegExp(`\\b${R}\\s+(?:can\\s+|should\\s+|must\\s+|will\\s+be\\s+able\\s+to\\s+|needs?\\s+to\\s+|to\\s+|(?:need|needs)\\s+accounts\\s+to\\s+)?(${CAPABILITY_VERB}s?\\b[^.,;\\n]{1,40})`, 'i'),
      new RegExp(`\\b${PRODUCT_NOUN}\\s+(?:so\\s+(?:that\\s+)?\\w+\\s+can|to)\\s+(${CAPABILITY_VERB}\\b[^.,;\\n]{1,40})`, 'i'),
    ];

    const matches = [];
    const seenLower = new Set();

    for (const pat of featurePatterns) {
      for (const m of findAllMatches(text, pat)) {
        if (!acceptMatch(text, m.index, m.index + m.quote.length, ctx)) continue;
        const key = m.quote.toLowerCase();
        if (!seenLower.has(key)) {
          seenLower.add(key);
          matches.push(m);
        }
      }
    }

    const spans = matches.map((m) => [m.index, m.index + m.quote.length]);
    const overlaps = (a, b) => spans.some(([s, e]) => a < e && s < b);
    for (const pat of categoryPatterns) {
      for (const m of findAllMatchesWithGroups(text, pat)) {
        // Use the capability verb phrase (group 1) as the feature quote when present.
        const quote = (m.group || m.quote).trim().replace(/\s+(?:and|or)$/i, '');
        const start = m.group ? m.index + m.quote.indexOf(m.group) : m.index;
        const end = start + quote.length;
        if (!quote || overlaps(start, end)) continue;
        if (STOP_WORDS.has(quote.split(/\s+/)[0].toLowerCase()) && !m.group) continue;
        if (!acceptMatch(text, start, end, ctx)) continue;
        const key = quote.toLowerCase();
        if (seenLower.has(key)) continue;
        seenLower.add(key);
        spans.push([start, end]);
        matches.push({ quote, index: start });
      }
    }

    // A feature phrase that is the deliverable itself ("Admin panel for our SaaS") is not a feature.
    const deliverable = DECISION_EXTRACTORS.deliverable(text, null);
    return matches.filter(
      (m) => !(deliverable && m.index === deliverable.index && m.quote.toLowerCase() === deliverable.quote.toLowerCase())
    );
  },

  deadline: (text, ctx) => {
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
      const m = findFirstMatch(text, pat, ctx);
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

  budget: (text, ctx) => {
    const patterns = [
      // Indian notation: "Rs. 3,00,000", "₹2 lakh", "1.5 lakh INR", "2 crore", "15000 rs".
      /(?:\b(?:Rs\.?|INR)|₹)\s*\d[\d,]*(?:\.\d+)?(?:\s*(?:lakhs?|lacs?|crores?|cr|k)\b)?|\b\d[\d,]*(?:\.\d+)?\s*(?:lakhs?|lacs?|crores?)\b(?:\s*(?:INR|rupees|Rs\.?))?|\b\d[\d,]*(?:\.\d+)?\s*(?:rs|rupees)\b\.?/i,
      /(?:budget\s+(?:is|of|:)\s*)?(?:[$€£₹]|(?:USD|EUR|GBP|INR)\s*)\s*\d[\d,]*(?:\.\d{1,2})?(?:\s*[kK])?(?:\s*(?:-|to|–)\s*(?:[$€£₹]|(?:USD|EUR|GBP|INR)\s*)?\s*\d[\d,]*(?:\.\d{1,2})?(?:\s*[kK])?)?(?:\s*\/\s*(?:hr|hour|month))?/i,
      /\b\d[\d,]*(?:\.\d{1,2})?\s*[kK]?\s*(?:USD|EUR|GBP|INR|dollars)\b/i,
      /\bbudget\s+(?:is|of|:)\s*[$€£₹]?\d[\d,]*(?:\s*[kK])?/i,
    ];

    for (const pat of patterns) {
      const m = findFirstMatch(text, pat, ctx);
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

  contentSupply: (text, ctx) => {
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
        const qStart = clause.start + clause.text.indexOf(quote);
        if (!acceptMatch(text, qStart, qStart + quote.length, ctx)) continue;
        return {
          quote,
          title: 'Content supply responsibility specified',
          note: 'Explicit ownership of text, images, or logo is stated.',
        };
      }
    }
    return null;
  },

  designStyle: (text, ctx) => {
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
      const m = findFirstMatch(text, pat, ctx);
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

  hostingDomain: (text, ctx) => {
    const clauses = splitIntoClauses(text);
    const hostingPat =
      /\b(?:Vercel|Netlify|AWS|Cloudflare(?:\s+Pages)?|DigitalOcean|Heroku|GoDaddy|Namecheap|hosting|domain(?:\s+name)?)\b/i;
    for (const clause of clauses) {
      if (hostingPat.test(clause.text)) {
        const m = clause.text.match(
          /\b(?:host(?:ing)?\s+on\s+(?:[^\n;.]|\.(?!\s|$))+|we\s+own\s+(?:our\s+)?(?:AWS|Vercel|Netlify|domain)(?:[^\n;.]|\.(?!\s|$))*|(?:domain|hosting)\s+(?:is|on|with|at)\s+(?:[^\n;.]|\.(?!\s|$))+|(?:deploy|host)\s+(?:on|to)\s+(?:our\s+)?(?:Vercel|Netlify|AWS|Cloudflare(?:\s+Pages)?|DigitalOcean|Heroku)(?:[^\n;.]|\.(?!\s|$))*)/i
        );
        const quote = (m ? m[0] : clause.text).trim().replace(/[.]+$/, '');
        const qStart = clause.start + clause.text.indexOf(quote);
        if (!acceptMatch(text, qStart, qStart + quote.length, ctx)) continue;
        return {
          quote,
          title: 'Hosting & domain specified',
          note: 'Hosting environment or domain ownership explicitly stated.',
        };
      }
    }
    return null;
  },

  usersRoles: (text, ctx) => {
    // Category rules (LABELLING.md: a named user type with a capability, or an access model).
    const R = USER_ROLE_NOUN;
    const patterns = [
      /\busers\s+and\s+roles\s*:\s*[^.\n;]+/i,
      /\busers\s+include\s+[^.\n;]+/i,
      /\broles\s*:\s*[^.\n;]+/i,
      /\b(?:public\s+(?:visitors|users)\s+only|no\s+(?:user\s+)?accounts?\s+(?:needed|required)|no\s+login\s+required)\b/i,
      /\b(?:customers\s+and\s+(?:compliance\s+)?admins?|Admin,\s*Analyst,\s*and\s+Viewer|admin\s+and\s+(?:end\s+)?users?)\b/i,
      // Access model: guest checkout, read-only for everyone, a single admin account.
      /\b(?:(?:customers|users|buyers)\s+check\s*out\s+as\s+guests?|guest\s+checkout|read-only\s+for\s+(?:everyone|all(?:\s+users)?)|(?:one|a\s+single)\s+admin\s+account)\b/i,
      // Role(s) + accounts / logins / permissions / access.
      new RegExp(`\\b${R}(?:\\s*(?:,|and)\\s*${R})*\\s+(?:need|needs|will\\s+have|have|has|get|gets|require|requires)\\s+(?:separate\\s+|different\\s+|their\\s+own\\s+|own\\s+)?(?:accounts?|logins?|permissions|access(?:\\s+levels?)?|roles)\\b`, 'i'),
      // Named roles: "Viewer and editor roles".
      new RegExp(`\\b${R}(?:\\s*,\\s*${R})*\\s+(?:and|or)\\s+${R}\\s+roles\\b`, 'i'),
      // How a role signs in: "Partners authenticate with API keys", "Drivers log in with ...".
      // Verb form only ("log in"), so the feature noun "user login" is not read as a role.
      new RegExp(`\\b${R}\\s+(?:log\\s+in|logs\\s+in|sign\\s+in|signs\\s+in|authenticate)\\b[^.;\\n]{0,40}`, 'i'),
      // Role + capability: "support can refund users", "admin see order", "Clients deposit".
      // Project-work verbs (write, provide, send, ...) describe who does the project, not app users.
      new RegExp(`\\b${R}\\s+(?:can|should|must|will\\s+be\\s+able\\s+to|need\\s+to|needs\\s+to|to|see|sees|view|views|deposit|deposits|get\\s+paid|gets\\s+paid|order|orders|book|books|approve|approves|manage|manages|update|updates|refund|refunds|track|tracks)\\s+(?!(?:write|provide|supply|send|deliver|create|design|give|hand|host|build|pay\\s+(?:you|us)|help)\\b)[^.,;\\n]{1,40}`, 'i'),
    ];
    for (const pat of patterns) {
      const m = findFirstMatch(text, pat, ctx);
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

  definitionOfDone: (text, ctx) => {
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
      const m = findFirstMatch(text, pat, ctx);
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

  revisions: (text, ctx) => {
    const patterns = [
      /\b(?:includes?\s+|up\s+to\s+)?(?:\d+|one|two|three|four|five|no|unlimited)\s+(?:rounds?\s+of\s+)?revisions?(?:\s+rounds?)?\b/i,
      /\b\d+\s+revision\s+rounds?\b/i,
    ];
    for (const pat of patterns) {
      const m = findFirstMatch(text, pat, ctx);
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
      guardRejections: [],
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
  const rejectedMatches = [];
  const ctxFor = (key) => ({ key, rejected: rejectedMatches });

  for (const decision of FIXED_DECISIONS) {
    if (decision.key === 'featureList') {
      const featureMatches = DECISION_EXTRACTORS.featureList(text, ctxFor('featureList'));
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
    const result = extractorFn ? extractorFn(text, ctxFor(decision.key)) : null;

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

  // 2b. Hedged or asked values for decisions that stayed Missing become Unclear items, so the
  //     client is asked to confirm them. Negated matches are simply not Confirmed.
  const GUARD_TEXT = {
    hedged: {
      title: 'Tentative value — not confirmed',
      note: 'The client hedged this value (e.g. "maybe", "around", "likely"), so it is not treated as settled.',
    },
    question: {
      title: 'Asked, not stated',
      note: 'The client asked about this rather than stating it, so it is not treated as settled.',
    },
  };
  const seenGuard = new Set();
  rejectedMatches.forEach((r, i) => {
    const guard = GUARD_TEXT[r.reason];
    if (!guard) return;
    if (decisionOutcomeMap.get(r.key)?.status === 'Confirmed') return;
    const quote = text.slice(r.start, r.end).trim();
    const dedupe = `${r.key}:${quote.toLowerCase()}`;
    if (!quote || seenGuard.has(dedupe)) return;
    seenGuard.add(dedupe);
    const decision = FIXED_DECISIONS.find((d) => d.key === r.key);
    const outcome = decisionOutcomeMap.get(r.key);
    if (outcome && !outcome.relatedUnclearQuotes.includes(quote)) {
      outcome.relatedUnclearQuotes = [...outcome.relatedUnclearQuotes, quote];
    }
    candidateItems.push({
      id: `guard-${r.reason}-${r.key}-${i}`,
      label: 'Unclear',
      title: `${guard.title}: ${decision.title}`,
      quote,
      note: guard.note,
      question: `Please confirm: ${decision.missingQuestion}`,
      priority: decision.priority,
      category: r.reason,
      decisionKey: r.key,
      source: 'rules',
    });
  });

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
    // Matches the context guard refused (negated / hedged / asked), with exact quotes.
    // Used by the reply loop to spot "we no longer need X".
    guardRejections: rejectedMatches.map((r) => ({
      key: r.key,
      reason: r.reason,
      quote: text.slice(r.start, r.end).trim(),
      match: text.slice(r.matchStart ?? r.start, r.end).trim(),
    })),
    isEmpty: false,
  };
}
