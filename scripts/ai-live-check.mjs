/**
 * Live check of each configured AI provider, one at a time, through the same code as /api/extract
 * (strict JSON parsing + quote validator). Prints provider, model, outcome and timing only:
 * never a key and never the response text.
 *
 *   DATABASE_URL= node scripts/ai-live-check.mjs
 */
import { loadConfig, KNOWN_AI_PROVIDERS } from '../server/config.js';
import { checkAiHealth, createAiHealthTracker, runVerifiedAiExtraction } from '../server/aiService.js';

const SAMPLE =
  'We need an online store on Shopify with about 60 products and a wishlist. Budget is $5,000 and we must launch by 1 March 2027. We will send all product photos.';

const base = loadConfig({ DATABASE_URL: '' });
const listed = process.argv[2] ? process.argv[2].split(',') : KNOWN_AI_PROVIDERS;
let failed = 0;
for (const name of listed) {
  const config = { ...base, aiProviders: [name], aiTotalTimeoutMs: 20000 };
  const keyed = name === 'gemini' ? Boolean(base.geminiApiKey) : name === 'groq' ? Boolean(base.groqApiKey) : false;
  if (!keyed) {
    console.log(`[ai-live-check] ${name}: no key configured, skipped`);
    continue;
  }
  const t0 = Date.now();
  const health = await checkAiHealth(config, fetch, createAiHealthTracker(), { enableLogging: false });
  const t1 = Date.now();
  const res = await runVerifiedAiExtraction(SAMPLE, config, fetch, null, { enableLogging: false });
  const t2 = Date.now();
  const outcome = res.ok
    ? `OK provider=${res.provider} model=${res.model} verified=${res.proposals.length} rejected=${res.rejectedCount}`
    : `FAILED code=${res.code} kind=${res.kind}`;
  if (!res.ok || !health.available) failed += 1;
  console.log(`[ai-live-check] ${name}: health available=${health.available}${health.reason ? ` (${health.reason})` : ''} in ${t1 - t0} ms; extract ${outcome} in ${t2 - t1} ms`);
}
process.exitCode = failed ? 1 : 0;
