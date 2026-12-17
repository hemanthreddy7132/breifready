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

  // 5. Client questionnaire round trip (Stage 3). Creates one questionnaire, answers it, then deletes it.
  await questionnaireChecks(health);
  console.log('[post-deploy-smoke] ALL CHECKS PASSED');
}

async function questionnaireChecks(health) {
  const json = (method, body) => ({ method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  assert.ok(health.questionnaires, 'Expected /api/health to report questionnaires (deploy predates Stage 3?)');
  assert.equal(
    health.questionnaires.available,
    true,
    `Questionnaires unavailable on a deployed service with a database (${health.questionnaires.reason}). Has migration 002 been run?`
  );

  const robots = await fetch(`${baseUrl}/robots.txt`);
  assert.equal(robots.status, 200, 'Expected robots.txt');
  const robotsText = await robots.text();
  assert.ok(robotsText.includes('Disallow: /q/') && robotsText.includes('Disallow: /owner/'), 'robots.txt must disallow /q/ and /owner/');

  const createRes = await fetch(
    `${baseUrl}/api/questionnaires`,
    json('POST', {
      title: 'Post-deploy smoke check',
      questions: [
        { text: 'What is your budget?', decisionKey: 'budget' },
        { text: 'Anything else?' },
      ],
      expiresInDays: 1,
    })
  );
  assert.equal(createRes.status, 201, `Expected 201 on POST /api/questionnaires, got ${createRes.status}`);
  const created = await createRes.json();
  assert.match(created.clientToken, /^[A-Za-z0-9_-]{43}$/, 'Expected a 43-character client token');
  assert.notEqual(created.clientToken, created.ownerToken, 'Client and owner tokens must differ');
  const q = `${baseUrl}/api/q/${created.clientToken}`;
  const owner = `${baseUrl}/api/owner/${created.ownerToken}`;

  try {
    const page = await fetch(`${baseUrl}${created.clientPath}`);
    assert.equal(page.status, 200, 'Expected the client page to load');
    assert.equal(page.headers.get('x-robots-tag'), 'noindex, nofollow, noarchive', 'Client page must be noindex');
    assert.equal(page.headers.get('set-cookie'), null, 'No cookies on the client page');

    const view = await fetch(q);
    assert.equal(view.status, 200, `Expected 200 on GET /api/q/:token, got ${view.status}`);
    const viewBody = await view.json();
    assert.equal(viewBody.questions.length, 2);
    assert.ok(!JSON.stringify(viewBody).includes('decisionKey'), 'Client view must not expose decision keys');

    const guess = await fetch(`${baseUrl}/api/q/${'A'.repeat(43)}`);
    assert.equal(guess.status, 404, `Expected 404 for a guessed token, got ${guess.status}`);

    const empty = await fetch(`${q}/answers`, json('POST', { answers: [] }));
    assert.equal(empty.status, 400, `Expected 400 for an empty submission, got ${empty.status}`);

    const submit = await fetch(`${q}/answers`, json('POST', { answers: [{ id: 'q1', answer: 'Smoke test: $1,000' }] }));
    assert.equal(submit.status, 201, `Expected 201 on submit, got ${submit.status}`);
    const again = await fetch(`${q}/answers`, json('POST', { answers: [{ id: 'q1', answer: 'again' }] }));
    assert.equal(again.status, 409, `Expected 409 on a second submit, got ${again.status}`);

    const ownerView = await (await fetch(owner)).json();
    assert.equal(ownerView.status, 'answered');
    assert.equal(ownerView.answers[0].answer, 'Smoke test: $1,000');

    const revoke = await fetch(`${owner}/revoke`, { method: 'POST' });
    assert.equal(revoke.status, 200, `Expected 200 on revoke, got ${revoke.status}`);
    assert.equal((await fetch(q)).status, 410, 'Expected 410 for a revoked questionnaire');
  } finally {
    const del = await fetch(owner, { method: 'DELETE' });
    assert.equal(del.status, 200, `Expected 200 on DELETE /api/owner/:token, got ${del.status}`);
  }
  assert.equal((await fetch(owner)).status, 404, 'Expected 404 after delete');
  assert.equal((await fetch(q)).status, 404, 'Expected client 404 after delete');
  console.log('[post-deploy-smoke] questionnaire create/view/submit/owner/revoke/delete -> 201/200/201(409)/200/200/200 -> 404');
}

main().catch((err) => {
  console.error('[post-deploy-smoke] FAILED:', err.message);
  process.exit(1);
});
