/**
 * Integrity check for benchmark/dataset.json (see benchmark/LABELLING.md).
 * Fails if any gold quote is not an exact case-insensitive substring of its request,
 * if a decision key is unknown, if ids repeat, or if there are fewer than 60 requests.
 * Usage: node benchmark/check-dataset.mjs
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { FIXED_DECISIONS } from '../src/data/decisionList.js';

const DECISION_KEYS = new Set(FIXED_DECISIONS.map((d) => d.key));
const MIN_REQUESTS = 60;
const MIN_HELDOUT = 20;

export function loadDataset() {
  const url = new URL('./dataset.json', import.meta.url);
  return JSON.parse(readFileSync(fileURLToPath(url), 'utf8'));
}

export function checkDataset(dataset) {
  const errors = [];
  const requests = Array.isArray(dataset?.requests) ? dataset.requests : [];
  if (requests.length < MIN_REQUESTS) {
    errors.push(`Expected at least ${MIN_REQUESTS} requests, found ${requests.length}.`);
  }

  const seen = new Set();
  for (const r of requests) {
    const where = `[${r.id}]`;
    if (!r.id || seen.has(r.id)) errors.push(`${where} missing or duplicate id`);
    seen.add(r.id);
    if (typeof r.text !== 'string' || !r.text.trim()) errors.push(`${where} empty text`);
    if (r.split !== 'tuning' && r.split !== 'heldout') errors.push(`${where} split must be "tuning" or "heldout"`);
    const lower = String(r.text || '').toLowerCase();
    const mustBeSubstring = (quote, field) => {
      if (typeof quote !== 'string' || !quote.trim()) {
        errors.push(`${where} ${field}: empty quote`);
      } else if (!lower.includes(quote.toLowerCase())) {
        errors.push(`${where} ${field}: "${quote}" is not a substring of the request`);
      }
    };

    for (const [key, quotes] of Object.entries(r.confirmed || {})) {
      if (!DECISION_KEYS.has(key)) errors.push(`${where} unknown decision key "${key}"`);
      if (!Array.isArray(quotes) || quotes.length === 0) errors.push(`${where} ${key}: needs evidence`);
      (quotes || []).forEach((q) => mustBeSubstring(q, `confirmed.${key}`));
    }
    // Rule F1: when Feature list is Confirmed, its evidence is exactly the features list.
    if (r.confirmed?.featureList) {
      const ev = [...r.confirmed.featureList].sort().join('\u0000');
      const feats = [...(r.features || [])].sort().join('\u0000');
      if (ev !== feats) errors.push(`${where} rule F1: confirmed.featureList must equal features`);
    }
    // Rule R1: "works on phones" / "mobile-friendly" / "responsive" means responsive web, never iOS/Android.
    if (/works on phones|mobile[- ]friendly|\bresponsive\b/i.test(r.text || '')) {
      const platform = (r.confirmed?.platform || []).join(' ');
      if (/\b(?:iOS|Android|mobile app|both stores)\b/i.test(platform) && !/\b(?:iOS|Android|mobile app|both stores)\b/i.test(r.text.replace(/works on phones|mobile[- ]friendly|responsive/gi, ''))) {
        errors.push(`${where} rule R1: phone-friendly wording must label Platform as responsive web, not a mobile platform`);
      }
    }
    for (const field of ['features', 'unclear', 'notConfirmed']) {
      if (!Array.isArray(r[field])) errors.push(`${where} ${field} must be an array`);
      (r[field] || []).forEach((q) => mustBeSubstring(q, field));
    }
  }
  const heldout = requests.filter((r) => r.split === 'heldout').length;
  if (heldout < MIN_HELDOUT) errors.push(`Expected at least ${MIN_HELDOUT} held-out requests, found ${heldout}.`);
  return { ok: errors.length === 0, errors, count: requests.length, heldout };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const result = checkDataset(loadDataset());
  if (!result.ok) {
    console.error(`Dataset check FAILED (${result.errors.length} error(s)):`);
    result.errors.forEach((e) => console.error(`  - ${e}`));
    process.exit(1);
  }
  const confirmedCells = loadDataset().requests.reduce((n, r) => n + Object.keys(r.confirmed).length, 0);
  console.log(`Dataset OK: ${result.count} requests, ${confirmedCells} Confirmed / ${result.count * 12 - confirmedCells} Missing decision labels.`);
}
