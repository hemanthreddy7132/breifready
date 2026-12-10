/**
 * Post-deploy smoke verification script.
 * Usage:
 *   node scripts/post-deploy-smoke.mjs https://your-service.onrender.com
 *   # or set BASE_URL=https://your-service.onrender.com
 */
import assert from 'node:assert/strict';

const rawUrl = process.argv[2] || process.env.BASE_URL || '';
if (!rawUrl.trim()) {
  console.error('Usage: node scripts/post-deploy-smoke.mjs <base-url>');
  process.exit(1);
}

const baseUrl = rawUrl.trim().replace(/\/$/, '');

async function main() {
  console.log(`[post-deploy-smoke] Target: ${baseUrl}`);

  // 1. Frontend SPA check
  const homeRes = await fetch(`${baseUrl}/`);
  assert.equal(homeRes.status, 200, `Expected 200 on GET /, got ${homeRes.status}`);
  const homeHtml = await homeRes.text();
  assert.ok(homeHtml.includes('BriefReady'), 'Expected BriefReady HTML from GET /');
  console.log('[post-deploy-smoke] GET / -> 200 (SPA HTML)');

  // 2. Health endpoint
  const healthRes = await fetch(`${baseUrl}/api/health`);
  assert.equal(healthRes.status, 200, `Expected 200 on GET /api/health, got ${healthRes.status}`);
  const health = await healthRes.json();
  assert.equal(health.status, 'ok');
  console.log('[post-deploy-smoke] GET /api/health -> 200', JSON.stringify(health));

  // 3. Extract endpoint
  const extractRes = await fetch(`${baseUrl}/api/extract`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      text: 'Build a React website with a contact form and Stripe checkout by August 1, 2026.',
    }),
  });
  const extractJson = await extractRes.json().catch(() => ({}));

  if (health.ai?.configured) {
    assert.equal(
      health.ai.available,
      true,
      `AI is configured on server but /api/health reported available=false (${health.ai.reason || 'unknown'})`
    );
    assert.equal(
      extractRes.status,
      200,
      `Expected 200 on POST /api/extract, got ${extractRes.status} (${extractJson.code || extractJson.error})`
    );
    assert.ok(Array.isArray(extractJson.proposals), 'Expected proposals array from /api/extract');
    console.log(
      `[post-deploy-smoke] POST /api/extract -> 200 (proposals=${extractJson.proposals.length}, rejected=${extractJson.rejectedCount})`
    );
  } else {
    assert.equal(extractRes.status, 503, `Expected 503 when AI unconfigured, got ${extractRes.status}`);
    console.log('[post-deploy-smoke] POST /api/extract -> 503 AI_UNAVAILABLE (no key configured)');
  }

  // 4. Save / Load / Delete brief round trip
  assert.equal(
    health.database?.available,
    true,
    `Expected database.available=true on deployed service (${health.database?.reason || 'unavailable'})`
  );

  const saveRes = await fetch(`${baseUrl}/api/briefs`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      brief: [{ key: 'deliverable', label: 'Deliverable', value: 'React website', confirmed: true }],
      checklist: [{ id: 'smoke-chk-1', text: 'Deliver React website', quote: 'React website', done: false }],
      questions: [{ id: 'smoke-q-1', question: 'What is your budget?', priority: 'blocking' }],
      includeOriginalRequest: false,
    }),
  });
  assert.equal(saveRes.status, 201, `Expected 201 on POST /api/briefs, got ${saveRes.status}`);
  const saved = await saveRes.json();
  assert.ok(saved.token, 'Expected saved brief token');

  const loadRes = await fetch(`${baseUrl}/api/briefs/${encodeURIComponent(saved.token)}`);
  assert.equal(loadRes.status, 200, `Expected 200 on GET /api/briefs/:token, got ${loadRes.status}`);
  const loaded = await loadRes.json();
  assert.equal(loaded.originalRequest, null, 'Expected originalRequest to be null when not opted in');

  const delRes = await fetch(`${baseUrl}/api/briefs/${encodeURIComponent(saved.token)}`, {
    method: 'DELETE',
  });
  assert.equal(delRes.status, 200, `Expected 200 on DELETE /api/briefs/:token, got ${delRes.status}`);

  const afterDelRes = await fetch(`${baseUrl}/api/briefs/${encodeURIComponent(saved.token)}`);
  assert.equal(afterDelRes.status, 404, `Expected 404 after delete, got ${afterDelRes.status}`);

  console.log('[post-deploy-smoke] POST/GET/DELETE /api/briefs -> 201/200/200 -> 404');
  console.log('[post-deploy-smoke] ALL CHECKS PASSED');
}

main().catch((err) => {
  console.error('[post-deploy-smoke] FAILED:', err.message);
  process.exit(1);
});
