# Testing BriefReady

All checks run without production secrets. Run them with the keys blanked so `.env` cannot supply them (dotenv never overrides a variable that is already set, even to an empty value):

```powershell
$env:DATABASE_URL=''; $env:GEMINI_API_KEY=''
```

| Command | What it covers | Result (17 Dec 2026, round3) |
|---|---|---|
| `npm test` | Vitest (extractor, guard, validator, benchmark floors, reply loop, questionnaire import, questionnaire API on the in-memory store, backend incl. each AI failure kind, error boundary, wake-up retries, AI messages, export, retention wording, Docker context) + node:test client questions | 220 passed, 7 skipped (the real-PostgreSQL cases, which need `TEST_DATABASE_URL`) + 9 node:test passed |
| `npm run test:pg` | The same questionnaire API suite on **real PostgreSQL**, plus migration 002 shape (tables, indexes, cascade), hashes-only storage and database-down; and the **30-day brief expiry** on a real row (loads at 29 days, 404 at 30, cleanup deletes only that row) | 29 passed on PostgreSQL 18 (throwaway local cluster) |
| `npm run test:e2e` | Playwright on the built app: Round 2 flow, reply loop, questionnaire round trip with separate owner and client browsers, and Stage 4 (`e2e/stage4.spec.js`, below) | 25 passed with the in-memory store; 25 passed with `TEST_DATABASE_URL` set |
| `npm run smoke` | Boots the server without a database and probes every endpoint | passed |
| `npm run build` | Production bundle | passed |
| `npm run check:docker` | Every file the build or the server imports (and `public/`) is copied by the Dockerfile | passed |
| `npm run benchmark` | Extractor accuracy (tuning report; `--final` for held-out) | not rerun in Stage 4: the extractor did not change (held-out 93.2% accuracy, 95.5% Confirmed precision) |
| `node scripts/post-deploy-smoke.mjs <url>` | Live checks after a deploy, including a questionnaire create → answer → revoke → delete round trip | passed locally against a PostgreSQL-backed server; run on Render after deploy |

## Real PostgreSQL without touching production

`TEST_DATABASE_URL` is the only database the tests and the e2e server use. `tests/questionnaires.pg.test.js` and `scripts/e2e-server.mjs` refuse to run if it equals `DATABASE_URL` from the environment or from `.env`. A throwaway local cluster works well:

```powershell
& "C:\Program Files\PostgreSQL\18\bin\initdb.exe" -D "$env:TEMP\briefready-pg" -U postgres -A trust -E UTF8 --no-locale
& "C:\Program Files\PostgreSQL\18\bin\pg_ctl.exe" -D "$env:TEMP\briefready-pg" -o "-p 55432 -h 127.0.0.1" -l "$env:TEMP\briefready-pg.log" start
& "C:\Program Files\PostgreSQL\18\bin\createdb.exe" -h 127.0.0.1 -p 55432 -U postgres briefready_test
$env:TEST_DATABASE_URL = 'postgres://postgres@127.0.0.1:55432/briefready_test'
npm run test:pg
npm run test:e2e
```

## End-to-end servers

Playwright's global setup starts two servers:

- `127.0.0.1:4173`: `vite preview` of `dist/` with **no backend** (local-only journeys, "backend off").
- `127.0.0.1:4174`: `scripts/e2e-server.mjs`, `dist/` plus the real API with an in-memory questionnaire store, or PostgreSQL when `TEST_DATABASE_URL` is set. AI is always off there.

Run `npm run build` before `npm run test:e2e`; the tests use the built bundle.

## Benchmark integrity note

The "both app stores" extractor fix (a quantifier such as "both" read as part of a deliverable, "live in both app stores" → "both app") came **after** the final held-out run (`--final`, Stage 1). It was found while writing Stage 2 sample replies, not by looking at held-out data. Re-running the benchmark after the fix left `benchmark/results.json` and `benchmark/REPORT.md` byte-identical, so the published numbers still describe the shipped extractor. No other extractor change was made after the final run; the Stage 3 matcher change (`sourceTexts`) does not touch the extractor.

## Mutation checks done while writing tests

Each was applied, shown to fail at least one test, and reverted:

- Reply loop: removing quote re-verification in `applyReply`.
- Questionnaire API: disabling the honeypot; allowing a second submission; exposing decision keys to the client; dropping the noindex header; accepting an owner token on the client route.
- Import: running the extractor on the unmasked reply (labels included).

## Stage 4 checks (e2e/stage4.spec.js)

- **Error boundary**: a fault injected into number formatting (used by step 1 on every keystroke) makes the app fail to render; the page shows "Something went wrong on this page" with **Reload** (no error details), and after Reload the app works. "Start fresh" asks before deleting local data.
- **Cold start**: `/api/health` answers an HTML 503 twice, then succeeds: the "Waking up the server, the core review already works" banner shows, the sample review works meanwhile, and the app switches online by itself. With a fake clock, a server that never answers ends in "The server is not answering" with **Try again**. The client questionnaire page waits through a 502 the same way.
- **AI failures**: 503 busy, 429 from the provider, 429 from our limit, daily quota, timeout, bad JSON, a 200 that is not JSON, and no connection: each shows one line that ends "Your rule-based review is unchanged.", and steps 2, 4, 5 and 6 are byte-for-byte unchanged.
- **How it works**, **export** (both files, with an edit, and a double click downloads once) and **retention wording** in the create panel, next to the links, in the client notice and on the owner view.
- **UI audit** (`e2e/helpers/uiAudit.js`), light and dark, at 375, 768 and 1280 px, on every step, the client form, the thanks page and the owner view: text contrast at least 4.5:1 (3:1 for large text, placeholders included, disabled controls exempt), no horizontal scrolling, no focusable element whose outline is removed without a replacement, and zero console errors. It found the issues fixed in Stage 4 (placeholders, badges, green buttons, dark text on the client pages).
