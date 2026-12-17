/**
 * Smoke script: boots the Express server and checks every endpoint.
 * Exits 0 if all checks behave as expected, non-zero otherwise.
 */
import assert from 'node:assert/strict';
import { createApp } from '../server/app.js';
import { loadConfig } from '../server/config.js';
import { createPool, runMigrations } from '../server/db.js';

async function runSmoke() {
  const config = loadConfig({ PORT: '0' });
  const pool = createPool(config.databaseUrl);
  let dbReady = false;

  if (pool) {
    try {
      await runMigrations(pool);
      dbReady = true;
    } catch {
      dbReady = false;
    }
  }

  const { app } = createApp({ config, pool: dbReady ? pool : null, enableLogging: false });

  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });

  try {
    const { port } = server.address();
    const base = `http://127.0.0.1:${port}`;

    // 1. Health check
    const healthRes = await fetch(`${base}/api/health`);
    assert.equal(healthRes.status, 200);
    const health = await healthRes.json();
    assert.equal(health.status, 'ok');
    console.log('[smoke] GET /api/health -> 200', JSON.stringify(health));

    // 2. Extract validation check (empty text -> 400)
    const extractBad = await fetch(`${base}/api/extract`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: '' }),
    });
    assert.equal(extractBad.status, 400);
    const extractBadJson = await extractBad.json();
    assert.equal(extractBadJson.code, 'EMPTY_TEXT');
    console.log('[smoke] POST /api/extract (empty) -> 400 EMPTY_TEXT');

    // 3. Extract valid text check:
    // If an AI key is configured, health MUST report ai.available === true and extract MUST return 200 (502/504 FAIL).
    // If no AI key is configured, extract returns 503 AI_UNAVAILABLE.
    const extractOk = await fetch(`${base}/api/extract`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text: 'Build a React website with a contact form and Stripe checkout by August 1, 2026.',
      }),
    });
    const extractOkJson = await extractOk.json().catch(() => ({}));

    if (health.ai?.configured) {
      assert.equal(
        health.ai.available,
        true,
        `AI key is configured but /api/health reported ai.available=false (${health.ai.reason || 'unknown'})`
      );
      assert.equal(
        extractOk.status,
        200,
        `Expected 200 from /api/extract when AI key is configured, got ${extractOk.status} (${extractOkJson.code || extractOkJson.error})`
      );
      assert.ok(Array.isArray(extractOkJson.proposals), 'Expected proposals array in 200 response');
      console.log(
        `[smoke] POST /api/extract (live AI) -> 200 (proposals=${extractOkJson.proposals.length}, rejected=${extractOkJson.rejectedCount})`
      );
    } else {
      assert.equal(extractOk.status, 503, `Expected 503 when unconfigured, got ${extractOk.status}`);
      console.log('[smoke] POST /api/extract (unconfigured) -> 503 AI_UNAVAILABLE');
    }

    // 4. Briefs save/load/delete (or 503 DB_UNAVAILABLE if no Postgres running)
    const saveRes = await fetch(`${base}/api/briefs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        brief: [{ key: 'deliverable', label: 'Deliverable', value: 'website', confirmed: true }],
        checklist: [{ id: 'c1', text: 'Build website', done: false }],
        questions: [],
        includeOriginalRequest: false,
      }),
    });

    if (dbReady) {
      assert.equal(saveRes.status, 201);
      const saved = await saveRes.json();
      assert.ok(saved.token);

      const getRes = await fetch(`${base}/api/briefs/${saved.token}`);
      assert.equal(getRes.status, 200);

      const delRes = await fetch(`${base}/api/briefs/${saved.token}`, { method: 'DELETE' });
      assert.equal(delRes.status, 200);
      console.log('[smoke] POST/GET/DELETE /api/briefs -> 201/200/200');
    } else {
      assert.equal(saveRes.status, 503);
      const saveJson = await saveRes.json();
      assert.equal(saveJson.code, 'DB_UNAVAILABLE');
      console.log('[smoke] POST /api/briefs (no DB) -> 503 DB_UNAVAILABLE');
    }

    console.log('[smoke] ALL CHECKS PASSED');
  } finally {
    await new Promise((resolve) => server.close(resolve));
    if (pool) {
      await pool.end().catch(() => {});
    }
  }
}

runSmoke().catch((err) => {
  console.error('[smoke] FAILED:', err);
  process.exit(1);
});
