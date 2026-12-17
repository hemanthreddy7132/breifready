/**
 * Extractor accuracy benchmark. Scores src/engine/extractor.js against benchmark/dataset.json
 * using the rules in benchmark/LABELLING.md.
 *
 * Primary decision metric: ACCURACY = correct status over all request x decision labels
 * (the Round 2 submission promised 80% accuracy on decision detection). F1, precision and
 * recall are secondary.
 *
 * Usage:
 *   node benchmark/run.mjs                   # tuning report + held-out headline numbers only
 *   node benchmark/run.mjs --errors          # also list TUNING errors
 *   node benchmark/run.mjs --final [--errors]# full held-out report (final run only)
 *   node benchmark/run.mjs --json out.json   # write metrics as JSON (held-out headline only unless --final)
 */
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { analyzeRequest } from '../src/engine/extractor.js';
import { FIXED_DECISIONS } from '../src/data/decisionList.js';
import { loadDataset } from './check-dataset.mjs';

const KEYS = FIXED_DECISIONS.map((d) => d.key);
export const TARGETS = { decisionAccuracy: 0.8, confirmedPrecision: 0.9, decisionF1: 0.8 };
export const SPLITS = ['tuning', 'heldout'];

function spans(text, quote) {
  const out = [];
  if (!quote) return out;
  const t = text.toLowerCase();
  const q = quote.toLowerCase();
  let i = t.indexOf(q);
  while (i !== -1) {
    out.push([i, i + q.length]);
    i = t.indexOf(q, i + 1);
  }
  return out;
}

/** True when any occurrence of `a` overlaps any occurrence of any quote in `golds`. */
export function overlapsAny(text, a, golds) {
  const sa = spans(text, a);
  return (golds || []).some((g) =>
    spans(text, g).some(([gs, ge]) => sa.some(([s, e]) => s < ge && gs < e))
  );
}

const ratio = (n, d) => (d === 0 ? null : n / d);
const f1 = (p, r) => (p == null || r == null || p + r === 0 ? null : (2 * p * r) / (p + r));

/** Scores one split ('tuning' | 'heldout') or, with split = null, every request. */
export function runBenchmark(dataset = loadDataset(), { split = null } = {}) {
  const requests = split ? dataset.requests.filter((r) => r.split === split) : dataset.requests;
  return scoreRequests({ ...dataset, requests }, split || 'all');
}

/** Headline numbers only — safe to show for the held-out split before the final run. */
export function headline(result) {
  return {
    split: result.split,
    datasetVersion: result.datasetVersion,
    requests: result.requests,
    decisionAccuracy: result.decision.accuracy,
    alwaysMissingAccuracy: result.decision.alwaysMissingAccuracy,
    decisionF1: result.decision.f1,
    decisionPrecision: result.decision.precision,
    decisionRecall: result.decision.recall,
    confirmedPrecision: result.confirmedItems.precision,
    assumptionErrors: result.confirmedItems.assumptionErrors,
  };
}

function scoreRequests(dataset, splitName) {
  const perKey = Object.fromEntries(KEYS.map((k) => [k, { tp: 0, fp: 0, fn: 0, tn: 0 }]));
  const items = { correct: 0, total: 0, assumptionErrors: 0 };
  const errors = [];
  const perTag = {};

  for (const req of dataset.requests) {
    const { text } = req;
    const analysis = analyzeRequest(text);
    let reqCellsCorrect = 0;

    // 1. 12-decision detection
    for (const dec of analysis.decisions) {
      const gold = req.confirmed[dec.key];
      const goldConfirmed = Array.isArray(gold) && gold.length > 0;
      const predConfirmed = dec.status === 'Confirmed';
      const predQuotes = dec.key === 'featureList' ? dec.quotes || [] : [dec.quote];
      const matches = predConfirmed && goldConfirmed && predQuotes.some((q) => overlapsAny(text, q, gold));
      const c = perKey[dec.key];

      if (matches) {
        c.tp += 1;
        reqCellsCorrect += 1;
      } else if (predConfirmed) {
        c.fp += 1;
        if (goldConfirmed) c.fn += 1;
        errors.push({ id: req.id, decision: dec.key, type: goldConfirmed ? 'wrong-evidence' : 'false-confirmed', predicted: predQuotes.join(' | '), gold: gold || [] });
      } else if (goldConfirmed) {
        c.fn += 1;
        errors.push({ id: req.id, decision: dec.key, type: 'missed', predicted: '', gold });
      } else {
        c.tn += 1;
        reqCellsCorrect += 1;
      }
    }

    // 2. Confirmed-item precision (decision items + feature items; extras are not labelled in v1)
    for (const it of analysis.items) {
      if (it.label !== 'Confirmed') continue;
      const isFeature = it.category === 'feature';
      const isDecisionItem = String(it.id).startsWith('confirmed-');
      if (!isFeature && !isDecisionItem) continue;
      const gold = isFeature ? req.features : req.confirmed[it.decisionKey];
      const ok = overlapsAny(text, it.quote, gold || []);
      items.total += 1;
      if (ok) items.correct += 1;
      else {
        const assumption = overlapsAny(text, it.quote, req.notConfirmed);
        if (assumption) items.assumptionErrors += 1;
        errors.push({ id: req.id, decision: isFeature ? 'feature' : it.decisionKey, type: assumption ? 'item-assumption' : 'item-unsupported', predicted: it.quote, gold: gold || [] });
      }
    }

    for (const tag of req.tags) {
      perTag[tag] = perTag[tag] || { requests: 0, cells: 0, correct: 0 };
      perTag[tag].requests += 1;
      perTag[tag].cells += 12;
      perTag[tag].correct += reqCellsCorrect;
    }
  }

  const total = Object.values(perKey).reduce(
    (a, c) => ({ tp: a.tp + c.tp, fp: a.fp + c.fp, fn: a.fn + c.fn, tn: a.tn + c.tn }),
    { tp: 0, fp: 0, fn: 0, tn: 0 }
  );
  const precision = ratio(total.tp, total.tp + total.fp);
  const recall = ratio(total.tp, total.tp + total.fn);
  const cells = dataset.requests.length * 12;
  const goldMissing = dataset.requests.reduce((n, r) => n + (12 - Object.keys(r.confirmed).length), 0);

  return {
    split: splitName,
    datasetVersion: dataset.version,
    requests: dataset.requests.length,
    decision: {
      accuracy: ratio(total.tp + total.tn, cells),
      alwaysMissingAccuracy: ratio(goldMissing, cells),
      precision,
      recall,
      f1: f1(precision, recall),
      ...total,
    },
    confirmedItems: { ...items, precision: ratio(items.correct, items.total) },
    perDecision: Object.fromEntries(
      KEYS.map((k) => {
        const c = perKey[k];
        const p = ratio(c.tp, c.tp + c.fp);
        const r = ratio(c.tp, c.tp + c.fn);
        return [k, { ...c, precision: p, recall: r, f1: f1(p, r) }];
      })
    ),
    perTag: Object.fromEntries(
      Object.entries(perTag).map(([t, v]) => [t, { ...v, accuracy: ratio(v.correct, v.cells) }])
    ),
    errors,
  };
}

const pct = (x) => (x == null ? '  n/a' : `${(x * 100).toFixed(1).padStart(5)}%`);

export function formatReport(r, { showErrors = false } = {}) {
  const lines = [];
  const meets = (v, t) => (v != null && v >= t ? 'MET' : 'NOT MET');
  lines.push(`[${r.split}] dataset v${r.datasetVersion}, ${r.requests} requests`);
  lines.push(`  Decision ACCURACY (primary): ${pct(r.decision.accuracy)}  (${r.decision.tp + r.decision.tn}/${r.requests * 12} labels; target ${pct(TARGETS.decisionAccuracy)} -> ${meets(r.decision.accuracy, TARGETS.decisionAccuracy)})`);
  lines.push(`  (an extractor that always answers Missing would score ${pct(r.decision.alwaysMissingAccuracy)})`);
  lines.push(`  Confirmed-item precision   : ${pct(r.confirmedItems.precision)}  (${r.confirmedItems.correct}/${r.confirmedItems.total}; target ${pct(TARGETS.confirmedPrecision)} -> ${meets(r.confirmedItems.precision, TARGETS.confirmedPrecision)})`);
  lines.push(`  Assumption errors          : ${r.confirmedItems.assumptionErrors} Confirmed item(s) overlapping negated/hedged/question phrases`);
  lines.push(`  Secondary: decision F1 ${pct(r.decision.f1)} (target ${pct(TARGETS.decisionF1)} -> ${meets(r.decision.f1, TARGETS.decisionF1)}), precision ${pct(r.decision.precision)}, recall ${pct(r.decision.recall)}`);
  lines.push(`  Cells: TP ${r.decision.tp}  FP ${r.decision.fp}  FN ${r.decision.fn}  TN ${r.decision.tn}`);
  lines.push('');
  lines.push('  Per decision            accuracy  precision  recall     F1     TP  FP  FN');
  for (const [k, c] of Object.entries(r.perDecision)) {
    const acc = (c.tp + c.tn) / r.requests;
    lines.push(`    ${k.padEnd(20)} ${pct(acc)}   ${pct(c.precision)}  ${pct(c.recall)}  ${pct(c.f1)}  ${String(c.tp).padStart(3)} ${String(c.fp).padStart(3)} ${String(c.fn).padStart(3)}`);
  }
  lines.push('');
  lines.push('  Per tag (decision accuracy)');
  for (const [t, v] of Object.entries(r.perTag).sort((a, b) => a[1].accuracy - b[1].accuracy)) {
    lines.push(`    ${t.padEnd(20)} ${pct(v.accuracy)}  (${v.requests} requests)`);
  }
  const byType = r.errors.reduce((m, e) => ((m[e.type] = (m[e.type] || 0) + 1), m), {});
  lines.push(`  Errors by type: ${JSON.stringify(byType)}`);
  if (showErrors) {
    lines.push('');
    for (const e of r.errors) {
      lines.push(`    [${e.id}] ${e.decision} ${e.type}: predicted "${e.predicted}" gold ${JSON.stringify(e.gold)}`);
    }
  }
  return lines.join('\n');
}

export function formatHeadline(h) {
  const meets = (v, t) => (v != null && v >= t ? 'MET' : 'NOT MET');
  return [
    `[${h.split}] dataset v${h.datasetVersion}, ${h.requests} requests — headline only (failures hidden until the final run)`,
    `  Decision ACCURACY (primary): ${pct(h.decisionAccuracy)}  (target ${pct(TARGETS.decisionAccuracy)} -> ${meets(h.decisionAccuracy, TARGETS.decisionAccuracy)})`,
    `  (an extractor that always answers Missing would score ${pct(h.alwaysMissingAccuracy)})`,
    `  Confirmed-item precision   : ${pct(h.confirmedPrecision)}  (target ${pct(TARGETS.confirmedPrecision)} -> ${meets(h.confirmedPrecision, TARGETS.confirmedPrecision)})`,
    `  Assumption errors          : ${h.assumptionErrors}`,
    `  Secondary: decision F1 ${pct(h.decisionF1)}, precision ${pct(h.decisionPrecision)}, recall ${pct(h.decisionRecall)}`,
  ].join('\n');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const final = process.argv.includes('--final');
  const showErrors = process.argv.includes('--errors');
  const tuning = runBenchmark(undefined, { split: 'tuning' });
  const heldout = runBenchmark(undefined, { split: 'heldout' });
  console.log(formatReport(tuning, { showErrors }));
  console.log('');
  console.log(final ? formatReport(heldout, { showErrors }) : formatHeadline(headline(heldout)));
  const jsonIdx = process.argv.indexOf('--json');
  if (jsonIdx !== -1 && process.argv[jsonIdx + 1]) {
    const out = { tuning, heldout: final ? heldout : headline(heldout) };
    writeFileSync(process.argv[jsonIdx + 1], `${JSON.stringify(out, null, 2)}\n`);
    console.log(`\nWrote ${process.argv[jsonIdx + 1]}`);
  }
}
