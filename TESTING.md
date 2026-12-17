# Testing BriefReady

All numbers below are from the final Round 3 runs on 17 Dec 2026 (branch `round3`, after the Stage 6 self-audit fixes), on Windows 11 with Node.js 25 and Chromium from Playwright.

Run the checks with the secrets blanked, so `.env` cannot supply them (dotenv never overrides a variable that is already set, even to an empty value):

```powershell
$env:DATABASE_URL=''; $env:GEMINI_API_KEY=''
```

```bash
export DATABASE_URL= GEMINI_API_KEY=
```

## Results

| Command | Result |
|---|---|
| `npm test` (Vitest) | **256 passed**, 13 skipped (the real-PostgreSQL cases; `test:pg` runs them) |
| `npm test` (node:test, `tests/clientQuestions.node.mjs`) | **9 passed** |
| `npm run test:pg` (real PostgreSQL 18, throwaway cluster) | **35 passed** |
| `npm run test:e2e`, in-memory questionnaire store | **39 passed** |
| `npm run test:e2e` with `TEST_DATABASE_URL` (real PostgreSQL) | **39 passed** (two runs in a row; the flush and Stage 6 specs also 8× in a row, 96/96) |
| `npm run build` | passed |
| `npm run check:docker` | passed |
| `npm run smoke` (server without a database) | ALL CHECKS PASSED |
| `npm run smoke:deploy -- http://127.0.0.1:<port>` against a local server on PostgreSQL | ALL CHECKS PASSED |
| `npm run smoke:deploy -- https://breifready-28cj.onrender.com` after the Stage 7 deploy (`AI_PROVIDERS=gemini,groq`) | ALL CHECKS PASSED: database and questionnaires available; Gemini was timing out on production, so **Groq (`openai/gpt-oss-120b`) answered** (4 verified, 0 rejected; a direct extract: 3 verified, 0 rejected, provider `groq`); saved-brief round trip on hashed tokens. The first smoke run hit an instance still starting during the deploy, which listed Gemini only; four later health checks listed both providers |
| `npm run benchmark` | held-out 93.2% accuracy, 95.5% Confirmed precision; tuning 98.3% / 100% (unchanged by the Stage 6 page-count rule) |

### Vitest by file

| File | Tests | Covers |
|---|---|---|
| `stage1Categories.test.js` | 37 | Users & roles, features, app deliverables, INR budgets, quantifier stop words |
| `replyLoop.test.js` | 32 | Reply matching, Changed and New scope, numbered and "Label:" answers, versions, restore, diff, storage re-verification |
| `questionnaires.test.js` | 28 | The shared questionnaire API suite on the in-memory store, plus database down, log masking, page headers, robots.txt |
| `backend.test.js` | 22 | Health, CORS, validation, rate limits, AI timeout/retry/fallback/malformed JSON, each AI failure kind, OpenAI key ignored, save/load/delete, cleanup, static serving, production env |
| `contextGuard.test.js` | 19 | Hedged, negated and asked values are not Confirmed |
| `extractor.test.js` | 17 | Fixture requests, the 12 decisions, brief and questions |
| `questionnaireReply.test.js` | 16 | Import format, quotes limited to the client's answers, limits, retention wording |
| `aiMessages.test.js` | 12 | One-line message for every AI failure kind |
| `dockerContext.test.js` | 7 | The Dockerfile copies every imported file (reproduces the 8df1047 deploy failure) |
| `wake.test.js` | 6 | Cold-start retry: what counts as "waking", give-up, abort |
| `errorBoundary.test.js` | 5 | Recovery screen, Reload, confirmation before "Start fresh" |
| `exportBrief.test.js` | 5 | Markdown and text export, escaping, empty outputs, a real review |
| `validator.test.js` | 5 | Exact-substring grounding |
| `benchmark.test.js` | 4 | Regression floors per split; `results.json` matches the scorer; targets unchanged |
| `stage6.test.js` | 11 | Hyphenated page counts ("5-page", hedged, "one-page", "multi-page", validator); the step 1 request draft (write, read, clear, blank, oversized, blocked storage); the page-hide flush (written synchronously and read first on reload, an older save finishing later cannot remove it, a newer save or clear does, full or missing storage) |
| `aiProviders.test.js` | 25 | Stage 7 provider chain: `AI_PROVIDERS` parsing and order, providers without a key skipped, Groq request shape (key only in the header, JSON mode), fallback on 503, 429, timeout, network error, non-JSON, JSON without `proposals` and 500, per-provider and total time budget, all providers failing (one clean "AI unavailable" message), daily cap and per-IP limit counted across providers, a hallucinated Groq quote rejected by the validator, health per provider with cached and shared probes |
| `accuracyPanel.test.js` | 3 | In-app Accuracy panel reads the committed results |
| `benchmarkDataset.test.js` | 1 | Dataset integrity (every gold quote is an exact substring; labelling rules) |
| `questionnaires.pg.test.js` | 1 (+ 25 with a database) | Guard against using `DATABASE_URL`; with `TEST_DATABASE_URL`: the API suite, migration 002 shape, hashes only, cascade, database down |
| `briefsCleanup.pg.test.js` | 0 (+ 3 with a database) | 30-day brief expiry on real rows |
| `briefTokens.pg.test.js` | 0 (+ 6 with a database) | Migration 003 from the pre-003 schema: backfilled hashes equal Node's SHA-256; a link saved before the migration loads and deletes; the previous release's exact SQL still works after it; new rows hold no plain token; wrong token and hash-as-token get 404; schema and constraint |

### Playwright by file

| File | Tests | Covers |
|---|---|---|
| `e2e/briefready.spec.js` | 4 | Empty state and 1–6 order, full flow with the backend off, save/delete via the API, database waking up |
| `e2e/replyLoop.spec.js` | 5 | Sample reply → version 2 → compare → copy; refresh mid-flow; double click and repeated reply; HTML in a reply shown as text; edge cases and "Delete all local data" |
| `e2e/questionnaire.spec.js` | 6 | Owner and client in separate browsers, import into step 7; reopen, revoke, delete; empty, oversized and double submit; guessed tokens; noindex and robots.txt; backend off |
| `e2e/stage6.spec.js` | 5 | Typed request survives a refresh and Clear removes it; "Start fresh" ends a crash loop caused by a saved draft; another tab does not get the draft; Save and AI dialogs from the keyboard (focus in, Tab trapped, Escape, focus back); unsent client answers survive a refresh and are dropped once sent |
| `e2e/flush.spec.js` | 7 | Reload **immediately** after Accept all, a single Reject and Apply (no wait, so only the flush can have saved them); hiding the tab writes the pending save synchronously; after "Delete all local data" leaving the page does not save the request again; typed request and client answer survive an immediate refresh |
| `e2e/aiProviders.spec.js` | 2 | The consent notice names every configured provider ("Google Gemini or Groq", or just one); the result says "answered by Groq"; a quote not in the request never appears |
| `e2e/stage4.spec.js` | 10 | Error screen, cold start (and never-ending cold start with a fake clock), every AI failure, How it works, export, retention wording, client form waiting through a 502, UI audit in light and dark |

## Real PostgreSQL without touching production

`TEST_DATABASE_URL` is the only database the tests and the e2e server use. Both real-database test files (through `tests/helpers/testDb.js`) and `scripts/e2e-server.mjs` refuse to run if it equals `DATABASE_URL` from the environment or from `.env`. A throwaway local cluster (Windows, PostgreSQL 18 installed):

```powershell
& "C:\Program Files\PostgreSQL\18\bin\initdb.exe" -D "$env:TEMP\briefready-pg" -U postgres -A trust -E UTF8 --no-locale
& "C:\Program Files\PostgreSQL\18\bin\pg_ctl.exe" -D "$env:TEMP\briefready-pg" -o "-p 55432 -h 127.0.0.1" -l "$env:TEMP\briefready-pg.log" start
& "C:\Program Files\PostgreSQL\18\bin\createdb.exe" -h 127.0.0.1 -p 55432 -U postgres briefready_test
$env:TEST_DATABASE_URL = 'postgres://postgres@127.0.0.1:55432/briefready_test'
npm run test:pg
npm run build
npm run test:e2e
```

The 30-day test cannot move PostgreSQL's clock, so it moves a saved row's own `created_at` and `expires_at` back by 29 days 23 hours and by 30 days 1 minute, which is exactly what the cleanup compares.

## End-to-end servers

Playwright's global setup starts two servers:

- `127.0.0.1:4173`: `vite preview` of `dist/` with **no backend** (local-only journeys).
- `127.0.0.1:4174`: `scripts/e2e-server.mjs`, `dist/` plus the real API with an in-memory questionnaire store, or PostgreSQL when `TEST_DATABASE_URL` is set. AI is always off there; AI failures are simulated by intercepting `/api/extract`.

Run `npm run build` before `npm run test:e2e`; the tests use the built bundle. First time on a machine: `npx playwright install chromium`.

## Extractor benchmark

Details: [benchmark/README.md](benchmark/README.md), labelling rules: [benchmark/LABELLING.md](benchmark/LABELLING.md), full report and every held-out failure: [benchmark/REPORT.md](benchmark/REPORT.md).

- **Data.** 62 realistic requests (dataset v1.1.0) **written and labelled by the AI coding agent**, not by real clients or independent labellers. Scores may therefore be optimistic.
- **Split.** 40 tuning / 22 held-out, stratified by tag, seed `20261217`, committed before any extractor tuning.
- **How the split was protected.** All extractor changes were tuned on the tuning split; the held-out run printed headline numbers only (no failures) until one final run (`--final`). Disclosed weakness: the very first baseline was measured on all 62 requests before the split and printed every error, so the agent saw some held-out failures once.

| Metric | Tuning (40) | Held-out (22) | Always-Missing reference (tuning / held-out) | Before Stage 1 (held-out) |
|---|---|---|---|---|
| Decision accuracy (primary) | 98.3% | **93.2%** | 70.8% / 72.0% | 87.1% |
| Confirmed-item precision | 100.0% | **95.5%** | n/a | 79.7% |
| Decision F1 | 97.1% | **85.1%** | 0% | 74.8% |
| Decision recall | 94.3% | **77.0%** | 0% | — |
| Assumption errors (Confirmed but hedged, negated or asked) | 0 | **0** | 0 | 13 |

Targets (held-out): accuracy ≥ 80%, Confirmed precision ≥ 90%, decision F1 ≥ 80%: all met. The 5-point gap between tuning and held-out accuracy is the measured overfitting. Weakest held-out decisions: Users & roles (F1 40%) and content supply (F1 57%).

**The "both app stores" note.** One extractor fix came after the final held-out run: "<modifier> app" read "live in both app stores" as a deliverable "both app"; quantifiers (both, all, each, every, either, other, same) are now stop words. It was found while writing the Stage 2 sample replies, not by looking at held-out data. Re-running the benchmark after the fix left `benchmark/results.json` and `benchmark/REPORT.md` byte-identical, so the published numbers describe the shipped extractor. No other extractor change was made after the final run.

`tests/benchmark.test.js` fails `npm test` if either split drops below its recorded floor, or if `results.json` no longer matches the scorer.

## Mutation checks

Each change below was made on purpose, shown to make at least one test fail, and reverted:

- Reply loop: removing quote re-verification in `applyReply`.
- Questionnaire API: disabling the honeypot; allowing a second submission; exposing decision keys to the client; dropping the noindex header; accepting an owner token on the client route.
- Import: running the extractor on the unmasked reply (question labels included).
- 30-day cleanup: changing the condition to `expires_at <= NOW() - interval '1 day'`.
- Error screen: removing the `ErrorBoundary` wrapper from `main.jsx`.
- AI messages: showing the raw server error instead of the one-line message.
- Migration 003: removing the backfill (the suite cannot start from the old schema), removing the trigger, or storing the plain token next to the hash.
- Page counts: removing the hyphen form from the page-count rule.
- Drafts: not clearing the request draft in "Start fresh"; not saving the client's unsent answers.
- AI provider chain: stopping after the first provider; skipping the validator for the second provider; counting the daily cap once per request; no per-provider time limit; treating non-JSON as success. Each fails at least one test in `aiProviders.test.js`.
- Page-hide flush: removing the `pagehide` / `visibilitychange` listeners in `App.jsx` fails the four reply-loop tests in `e2e/flush.spec.js` (a click followed at once by a refresh was lost). The request and client-answer tests pass either way, because those drafts are already written right after each change; the page-hide write is a backup for them.

## Accessibility and contrast audit

`e2e/helpers/uiAudit.js` runs inside the page and `e2e/stage4.spec.js` calls it in **light and dark** themes at **375, 768 and 1280 px**, on the empty app, after a review, after a matched reply, after creating a questionnaire, on the client form, the thanks page and the owner view. It fails on:

- text contrast below 4.5:1 (3:1 for large text), including placeholders, using alpha-blended backgrounds; disabled controls are exempt as in WCAG 1.4.3;
- any horizontal scrolling, naming the elements that stick out;
- a focusable element whose outline is removed without a ring or border replacement;
- any console error or uncaught page error.

It found and Stage 4 fixed: placeholders at 2.5–3.4:1, white on amber "HIGH" badges (3.2:1), white on the green Save brief button (3.65:1), dark-mode grey text on the client and owner pages (3.7:1), and those pages not following dark mode at all. Other keyboard checks: "Try it in 60 seconds" moves focus to the samples group and Tab reaches the first sample; buttons are native `<button>` elements. The Stage 6 audit found that the Save brief and AI consent dialogs did not take focus, did not trap Tab and ignored Escape; both now do, and return focus to the button that opened them (`src/components/useModalFocus.js`, tested in `e2e/stage6.spec.js`).

## Live AI checks (17 Dec 2026)

`npm run ai:live` (`scripts/ai-live-check.mjs`) calls each provider that has a key, once for health and once for extraction, and prints only provider, model, counts and timing. Three runs: Gemini (`gemini-flash-lite-latest`) and Groq (`openai/gpt-oss-120b`) each returned 6 verified, 0 rejected every time (Gemini 1.8–12.7 s, Groq 1.5–3.4 s). Forced fallbacks through the real chain: Gemini skipped (no key) → Groq answered in 1.4 s; Gemini given a model that does not exist (404 twice) → Groq answered in 2.4–2.9 s, daily cap count 2. The unit suite was also run with the real keys loaded and a preload that blocks and counts any request to an AI host: 0 requests.

## Dependency audit

`npm audit --omit=dev` (everything that ships): **0 vulnerabilities**. `npm audit` including dev tools: 3 (2 critical in `tinypool`, 1 moderate in `@vitest/mocker`), all inside Vitest 3, which runs only on a developer machine and is not in the production image (`npm ci --omit=dev`). Fixing them needs Vitest 4, a breaking upgrade deferred until after the final round (DECISIONS.md section 7).

## What is not covered

- **Real AI providers in the automated suites.** Unit and e2e tests mock Gemini and Groq (a run with the real keys loaded and AI hosts blocked made 0 requests); only `npm run ai:live` and the post-deploy smoke call the real APIs.
- **Other browsers.** Playwright runs Chromium only; Firefox, Safari and real phones were not tested.
- **Screen readers.** No manual screen-reader pass and no axe-style rule audit; the audit above covers contrast, overflow, focus styles and console errors only.
- **The Docker image itself.** `check:docker` checks the COPY lines against the import graph; the image is built by Render, not in the tests.
- **Load and abuse.** Rate limits are unit-tested; there is no load test.
- **Neon specifics.** Migrations and queries are tested on PostgreSQL 18 locally and exercised on Neon by the live smoke only.
- **Extractor beyond English and beyond the dataset.** 62 agent-written requests are a small sample; an independent, larger benchmark is on the roadmap.
- **Several tabs at once.** Version history edited in two tabs of the same browser is not tested.
