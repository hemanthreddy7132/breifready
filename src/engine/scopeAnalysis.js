/**
 * Scope Change Analysis engine (Round 3 — Feature 1).
 *
 * Compares a baseline brief version (e.g. Version 1 or an approved version) against either:
 *   - a newer version in the version chain, and/or
 *   - a newly pasted client message/change request.
 *
 * Identifies added, removed, and modified requirements across deliverables, timelines,
 * budgets, platforms, page counts, features, and expectations.
 * Flags factual scope-creep signals (never invents cost or time estimates).
 */
import { FIXED_DECISIONS } from '../data/decisionList.js';
import { analyzeRequest } from './extractor.js';
import { matchReply, sameValue } from './replyMatcher.js';
import { normalizeInputText } from './sanitize.js';

const DECISION_BY_KEY = new Map(FIXED_DECISIONS.map((d) => [d.key, d]));

const CATEGORY_MAP = {
  deliverable: 'deliverable',
  deadline: 'timeline',
  budget: 'budget',
  platform: 'platform',
  pageCount: 'pages',
  featureList: 'feature',
  usersRoles: 'expectation',
  definitionOfDone: 'expectation',
  revisions: 'expectation',
  contentSupply: 'expectation',
  designStyle: 'expectation',
  hostingDomain: 'expectation',
};

function shortHash(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

function makeChangeId(kind, key, beforeQuote, afterQuote) {
  return `sc-${kind}-${key || 'item'}-${shortHash(`${beforeQuote}|${afterQuote}`.toLowerCase())}`;
}

function extractFirstNumber(text) {
  const m = String(text || '').match(/\b(\d+(?:,\d{3})*(?:\.\d+)?)\b/);
  if (!m) return null;
  const n = Number(m[1].replace(/,/g, ''));
  return Number.isFinite(n) ? n : null;
}

function parseDateMs(text) {
  const s = String(text || '')
    .replace(/^(?:by|before|until|on|launch(?:\s+date)?|deadline(?:\s+is)?)\s+/i, '')
    .trim();
  if (!s || /\b(?:week|day|month|asap|soon|quick)\b/i.test(s)) return null;
  const ms = Date.parse(s);
  return Number.isFinite(ms) ? ms : null;
}

function decisionQuote(version, key) {
  const d = (version?.decisions || []).find((x) => x.key === key);
  if (!d || d.status !== 'Confirmed') return '';
  if (key === 'featureList') {
    const feats = (version?.items || [])
      .filter((it) => it.label === 'Confirmed' && it.category === 'feature' && it.quote)
      .map((it) => it.quote);
    if (feats.length) return feats.join(', ');
  }
  return d.quote || '';
}

function confirmedItemsByCategory(version, category) {
  return (version?.items || []).filter(
    (it) => it.label === 'Confirmed' && it.category === category && it.quote
  );
}

function assessModifiedScopeCreep(key, beforeQuote, afterQuote) {
  if (key === 'pageCount') {
    const a = extractFirstNumber(beforeQuote);
    const b = extractFirstNumber(afterQuote);
    if (a !== null && b !== null && b > a) {
      return {
        scopeCreep: true,
        impactNote: `Screen/page count increased from ${a} to ${b}. Review timeline and fee before accepting.`,
      };
    }
    if (a !== null && b !== null && b < a) {
      return {
        scopeCreep: false,
        impactNote: `Screen/page count reduced from ${a} to ${b}.`,
      };
    }
  }

  if (key === 'deadline') {
    const aMs = parseDateMs(beforeQuote);
    const bMs = parseDateMs(afterQuote);
    if (aMs !== null && bMs !== null && bMs < aMs) {
      return {
        scopeCreep: true,
        impactNote: 'Target deadline moved earlier than the baseline date. Confirm whether scope or schedule must adjust.',
      };
    }
    return {
      scopeCreep: false,
      impactNote: 'Timeline expectation changed from the baseline wording.',
    };
  }

  if (key === 'budget') {
    const a = extractFirstNumber(beforeQuote);
    const b = extractFirstNumber(afterQuote);
    if (a !== null && b !== null && b < a) {
      return {
        scopeCreep: true,
        impactNote: 'Stated budget decreased compared to the baseline. Confirm whether deliverables should be reduced.',
      };
    }
    return {
      scopeCreep: false,
      impactNote: 'Budget figure changed from the baseline wording.',
    };
  }

  if (key === 'revisions') {
    const a = extractFirstNumber(beforeQuote);
    const b = extractFirstNumber(afterQuote);
    if (a !== null && b !== null && b > a) {
      return {
        scopeCreep: true,
        impactNote: `Revision rounds increased from ${a} to ${b}.`,
      };
    }
  }

  if (key === 'deliverable' || key === 'platform' || key === 'usersRoles' || key === 'definitionOfDone') {
    return {
      scopeCreep: true,
      impactNote: `${DECISION_BY_KEY.get(key)?.title || 'Requirement'} changed from the baseline brief — verify impact on deliverables.`,
    };
  }

  return {
    scopeCreep: false,
    impactNote: `${DECISION_BY_KEY.get(key)?.title || 'Expectation'} was updated compared to the baseline.`,
  };
}

/**
 * Compares a baseline version against a newer version and/or a newly pasted client message.
 * Every change cites exact verbatim quotes from the baseline and/or updated wording.
 */
export function analyzeScopeChanges({
  baselineVersion,
  currentVersion = null,
  newClientText = '',
  openQuestions = [],
} = {}) {
  const changes = [];
  const seenIds = new Set();

  const pushChange = (entry) => {
    if (!entry || seenIds.has(entry.id)) return;
    seenIds.add(entry.id);
    changes.push(entry);
  };

  if (!baselineVersion) {
    return {
      changes: [],
      counts: { total: 0, added: 0, removed: 0, modified: 0, scopeCreep: 0 },
      hasScopeCreep: false,
    };
  }

  // 1. Compare baselineVersion -> currentVersion (when multiple versions exist)
  if (currentVersion && currentVersion !== baselineVersion) {
    for (const def of FIXED_DECISIONS) {
      if (def.key === 'featureList') continue; // Handled granularly per feature below
      const before = decisionQuote(baselineVersion, def.key);
      const after = decisionQuote(currentVersion, def.key);
      const category = CATEGORY_MAP[def.key] || 'expectation';

      if (!before && after) {
        pushChange({
          id: makeChangeId('added', def.key, '', after),
          kind: 'added',
          category,
          decisionKey: def.key,
          title: `${def.title} clarified`,
          beforeQuote: '',
          afterQuote: after,
          source: 'version',
          scopeCreep: false,
          impactNote: 'Previously missing decision was settled in a later version.',
        });
      } else if (before && !after) {
        pushChange({
          id: makeChangeId('removed', def.key, before, ''),
          kind: 'removed',
          category,
          decisionKey: def.key,
          title: `${def.title} reopened / removed`,
          beforeQuote: before,
          afterQuote: '',
          source: 'version',
          scopeCreep: false,
          impactNote: 'Previously confirmed decision is no longer settled and needs re-confirmation.',
        });
      } else if (before && after && !sameValue(before, after)) {
        const assessment = assessModifiedScopeCreep(def.key, before, after);
        pushChange({
          id: makeChangeId('modified', def.key, before, after),
          kind: 'modified',
          category,
          decisionKey: def.key,
          title: `${def.title} modified`,
          beforeQuote: before,
          afterQuote: after,
          source: 'version',
          scopeCreep: assessment.scopeCreep,
          impactNote: assessment.impactNote,
        });
      }
    }

    // Granular feature & constraint diff between baseline and current version
    for (const cat of ['feature', 'constraint']) {
      const baseItems = confirmedItemsByCategory(baselineVersion, cat);
      const currItems = confirmedItemsByCategory(currentVersion, cat);

      for (const curr of currItems) {
        const existed = baseItems.some((b) => sameValue(b.quote, curr.quote));
        if (!existed) {
          pushChange({
            id: makeChangeId('added', cat, '', curr.quote),
            kind: 'added',
            category: cat,
            decisionKey: cat === 'feature' ? 'featureList' : null,
            title: curr.newScope
              ? `New ${cat} added: ${curr.title}`
              : `${cat === 'feature' ? 'Feature' : 'Constraint'} added: ${curr.title}`,
            beforeQuote: '',
            afterQuote: curr.quote,
            source: 'version',
            scopeCreep: Boolean(curr.newScope || baseItems.length > 0),
            impactNote:
              curr.newScope || baseItems.length > 0
                ? 'Added beyond the baseline scope — potential scope creep. Confirm timeline/budget impact before building.'
                : 'Added to clarify previously empty scope.',
          });
        }
      }

      for (const base of baseItems) {
        const stillPresent = currItems.some((c) => sameValue(c.quote, base.quote));
        if (!stillPresent) {
          pushChange({
            id: makeChangeId('removed', cat, base.quote, ''),
            kind: 'removed',
            category: cat,
            decisionKey: cat === 'feature' ? 'featureList' : null,
            title: `${cat === 'feature' ? 'Feature' : 'Constraint'} removed: ${base.title}`,
            beforeQuote: base.quote,
            afterQuote: '',
            source: 'version',
            scopeCreep: false,
            impactNote: 'Removed from the baseline deliverables/constraints.',
          });
        }
      }
    }
  }

  // 2. Compare against a newly pasted client request / change message (without mutating versions)
  const cleanNewText = normalizeInputText(newClientText).trim();
  if (cleanNewText) {
    const compareTarget = currentVersion || baselineVersion;
    const match = matchReply({
      version: compareTarget,
      replyText: cleanNewText,
      openQuestions,
    });

    for (const upd of match.updates || []) {
      const def = DECISION_BY_KEY.get(upd.decisionKey);
      pushChange({
        id: makeChangeId('added', upd.decisionKey, '', upd.quote),
        kind: 'added',
        category: CATEGORY_MAP[upd.decisionKey] || 'expectation',
        decisionKey: upd.decisionKey,
        title: `${def?.title || upd.title} answered in new message`,
        beforeQuote: '',
        afterQuote: upd.quote,
        source: 'new-request',
        scopeCreep: false,
        impactNote: 'Settles an open decision from the current brief.',
      });
    }

    for (const chg of match.changes || []) {
      const def = DECISION_BY_KEY.get(chg.decisionKey);
      const isRemoval = chg.change === 'remove-feature';
      if (isRemoval) {
        pushChange({
          id: makeChangeId('removed', chg.decisionKey || 'feature', chg.fromValue || '', chg.quote),
          kind: 'removed',
          category: 'feature',
          decisionKey: chg.decisionKey || 'featureList',
          title: `Removal requested: ${chg.title}`,
          beforeQuote: chg.fromValue || '',
          afterQuote: chg.quote,
          source: 'new-request',
          scopeCreep: false,
          impactNote: 'Client asked to drop a previously confirmed item.',
        });
      } else {
        const assessment = assessModifiedScopeCreep(chg.decisionKey, chg.fromValue || '', chg.quote);
        pushChange({
          id: makeChangeId('modified', chg.decisionKey, chg.fromValue || '', chg.quote),
          kind: 'modified',
          category: CATEGORY_MAP[chg.decisionKey] || 'expectation',
          decisionKey: chg.decisionKey,
          title: `${def?.title || chg.title} changed in new message`,
          beforeQuote: chg.fromValue || '',
          afterQuote: chg.quote,
          source: 'new-request',
          scopeCreep: assessment.scopeCreep,
          impactNote: assessment.impactNote,
        });
      }
    }

    for (const ns of match.newScope || []) {
      pushChange({
        id: makeChangeId('added', 'newScope', '', ns.quote),
        kind: 'added',
        category: ns.category === 'constraint' ? 'constraint' : 'feature',
        decisionKey: ns.decisionKey || 'featureList',
        title: `Potential scope creep: ${ns.title}`,
        beforeQuote: '',
        afterQuote: ns.quote,
        source: 'new-request',
        scopeCreep: true,
        impactNote:
          'New requirement not present in the current brief. No cost or time estimate is assumed — confirm impact with client.',
      });
    }

    // Also compare all confirmed decisions in the new message directly against compareTarget
    // so free-form change requests ("we need 12 pages", "launch by July 1") are always caught.
    const newAnalysis = analyzeRequest(cleanNewText);
    for (const def of FIXED_DECISIONS) {
      if (def.key === 'featureList') continue;
      const newDec = newAnalysis.decisions.find((d) => d.key === def.key);
      if (newDec?.status !== 'Confirmed' || !newDec.quote) continue;
      const baseVal = decisionQuote(compareTarget, def.key);
      if (baseVal && !sameValue(baseVal, newDec.quote)) {
        const assessment = assessModifiedScopeCreep(def.key, baseVal, newDec.quote);
        pushChange({
          id: makeChangeId('modified', def.key, baseVal, newDec.quote),
          kind: 'modified',
          category: CATEGORY_MAP[def.key] || 'expectation',
          decisionKey: def.key,
          title: `${def.title} changed in new message`,
          beforeQuote: baseVal,
          afterQuote: newDec.quote,
          source: 'new-request',
          scopeCreep: assessment.scopeCreep,
          impactNote: assessment.impactNote,
        });
      }
    }
  }

  const counts = {
    total: changes.length,
    added: changes.filter((c) => c.kind === 'added').length,
    removed: changes.filter((c) => c.kind === 'removed').length,
    modified: changes.filter((c) => c.kind === 'modified').length,
    scopeCreep: changes.filter((c) => c.scopeCreep).length,
  };

  return {
    changes,
    counts,
    hasScopeCreep: counts.scopeCreep > 0,
  };
}

/** Plain-text scope change summary for copying or PDF export. */
export function formatScopeReportAsText(analysis, acknowledgedIds = new Set()) {
  const lines = ['SCOPE CHANGE ANALYSIS', '====================='];
  if (!analysis || analysis.changes.length === 0) {
    lines.push('No scope changes detected against the baseline brief.');
    return lines.join('\n');
  }
  lines.push(
    `Total: ${analysis.counts.total} (${analysis.counts.added} added, ${analysis.counts.modified} modified, ${analysis.counts.removed} removed, ${analysis.counts.scopeCreep} potential scope creep)`
  );
  lines.push('');
  for (const ch of analysis.changes) {
    const ack = acknowledgedIds.has(ch.id) ? '[Acknowledged]' : '[Needs review]';
    const creep = ch.scopeCreep ? ' [POTENTIAL SCOPE CREEP]' : '';
    lines.push(`- ${ack} [${ch.kind.toUpperCase()}]${creep} ${ch.title}`);
    if (ch.beforeQuote) lines.push(`    Before: "${ch.beforeQuote}"`);
    if (ch.afterQuote) lines.push(`    After:  "${ch.afterQuote}"`);
    if (ch.impactNote) lines.push(`    Note:   ${ch.impactNote}`);
  }
  return lines.join('\n');
}
