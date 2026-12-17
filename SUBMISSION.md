# BriefReady — Hackathon Submission

- **Live Deployed App**: https://breifready-28cj.onrender.com
- **Source Repository**: https://github.com/hemanthreddy7132/breifready

## Round 1 & Core Features Status

| Feature / Requirement | Status | Implementation |
| --- | --- | --- |
| Paste one request, side-by-side highlighted original wording | Completed | `RequestInput.jsx`, `HighlightedSource.jsx`, `sanitize.js` |
| Extract only explicitly stated deliverables, features, constraints, dates, responsibilities | Completed | `src/engine/extractor.js` |
| Label Confirmed / Unclear / Missing with verbatim quotes | Completed | `extractor.js`, `ExtractionReview.jsx` |
| Flag vague terms (`modern`, `simple`, `clean`, `ASAP`, `quickly`, `fast`, `professional`, `user-friendly`, etc.) as Unclear | Completed | `src/data/vagueWords.js` |
| Fixed 12-decision check (`Confirmed` or `Missing`) | Completed | `src/data/decisionList.js`, `ExtractionReview.jsx` |
| Editable Draft Brief (`"To be confirmed"` for unresolved fields) | Completed | `src/engine/briefBuilder.js`, `BriefOutputs.jsx` |
| Editable Deliverables Checklist from Confirmed details only | Completed | `briefBuilder.js`, `BriefOutputs.jsx` |
| Editable Prioritized Client Questions (blocking first) + 1-click Copy | Completed | `briefBuilder.js`, `BriefOutputs.jsx` |
| Quote grounding validator + `"N of N quotes verified"` | Completed | `src/engine/validator.js`, `Header.jsx`, `ExtractionReview.jsx` |
| Guided options by 5 project types + `"Chosen by user"` + page/screen count | Completed | `src/data/optionMenus.js`, `projectDetector.js`, `GuidedOptions.jsx` |
| Optional AI extraction layer (OFF by default, consent, server-side key, validator-gated) | Completed | `server/aiService.js`, `AiConsentModal.jsx`, `src/api/client.js` |
| Security: untrusted text escaped, no HTML injection, zero hardcoded secrets | Completed | `sanitize.js`, `helmet`, restricted `cors`, `express-rate-limit` |
| Additive Backend API + Optional PostgreSQL `"Save brief"` (30-day TTL) | Completed | `server/app.js`, `server/db.js`, `server/migrations/001_create_briefs.sql` |

## Completed Features
- **Zero-Login Core Workflow (Works Offline)**: Paste one client request, inspect side-by-side highlighted quotes (`Confirmed` vs `Unclear`), review all 12 fixed decisions (`Confirmed` or `Missing`), edit the generated Draft Brief (`"To be confirmed"` for unresolved fields), Deliverables Checklist (Confirmed details only), and Prioritized Questions (blocking first), and copy outputs in one click.
- **Quote Grounding Validator (`src/engine/validator.js`)**: Shared across both client rules and server AI extraction; verifies every `Confirmed` and `Unclear` quote is an exact case-insensitive substring of the pasted text, moves unverified items to `Missing`, and displays `"N of N quotes verified"`.
- **Guided Options by Project Type (`src/components/GuidedOptions.jsx`)**: Detects `Website`, `Online store`, `Payment app with admin and KYC`, `Mobile app`, or `Dashboard`; displays curated `Suggested` menus never auto-added to the brief; isolates ticked items into `"Chosen by user"` with a live chosen page/screen count.
- **Optional AI Extraction Layer (`server/aiService.js`, `src/api/client.js`, `AiConsentModal.jsx`)**: OFF by default, enabled only when `/api/health` confirms the live provider is available, asks explicit user consent before sending text, enforces strict JSON + timeout + 1 retry, passes every item through the shared validator, and falls back seamlessly to the rule engine.
- **Express API & Optional PostgreSQL Persistence (`/server`, `docker-compose.yml`, `server/migrations/`)**: `GET /api/health`, `POST /api/extract`, `POST /api/briefs`, `GET /api/briefs/:token`, `DELETE /api/briefs/:token` with `helmet`, CORS allowlist, rate limiting, strict validation, privacy-safe logging, 30-day TTL + cleanup job, and graceful offline/DB-down degradation.
- **Deployment Readiness & Verification**: `Dockerfile`, `.dockerignore`, `.env.example`, `DEPLOY.md`, Vitest unit/extractor/validator tests, Supertest backend suite, Playwright E2E suite, and smoke script (`scripts/smoke.mjs`).

## Technology and Implementation Details
- **Frontend**: React 19, Vite 6, Tailwind CSS v4, zero external UI component libraries.
- **Backend**: Node.js 20+ ESM, Express 5, `helmet`, `cors`, `express-rate-limit`, `pg`, `dotenv`.
- **Shared Grounding Validator**: `server/aiService.js` imports `validateItems` directly from `src/engine/validator.js` so server-side AI proposals undergo the exact same case-insensitive verbatim substring check as local rules.
- **Tests**: Vitest (`tests/extractor.test.js`, `tests/validator.test.js`), Supertest (`tests/backend.test.js`), Playwright (`e2e/briefready.spec.js`), and `scripts/smoke.mjs`.

## Changes from the Original Plan
1. **Added Express Backend & Optional PostgreSQL Database (`/server`, `docker-compose.yml`, `server/migrations/`)**:
   - **Why**: The original `PLAN.md` included only a minimal `api/extract.js` proxy. We replaced it with a full Express API (`server/app.js`, `server/index.js`, `server/config.js`, `server/validation.js`, `server/db.js`, `server/aiService.js`) to provide production security (`helmet`, CORS allowlist, body limits, rate limiting, privacy-preserving logging), model timeout + retry + shared validator enforcement, and optional `"Save brief"` share links.
   - **Core Resilience**: The core brief-building workflow still runs **100% locally in the browser** with the backend and database completely OFF. Backend and Postgres features are strictly additive: `/api/health` gates **AI Assist** and **Save brief**, and any offline/5xx/timeout response falls back cleanly to local mode.
   - **What Is Stored and For How Long**: Nothing is stored automatically. Only when the user clicks **Save brief** and confirms the consent notice does the server store the edited brief JSON, checklist JSON, questions JSON, and—only if the user explicitly ticks the unchecked-by-default checkbox—the original pasted text, keyed by a random 256-bit token. Records automatically expire after **30 days** (`expires_at`), can be deleted immediately via `DELETE /api/briefs/:token`, and expired rows are purged by a periodic cleanup job.
2. **Added Centralized Frontend API Client & Deployment Artifacts**:
   - Added `src/api/client.js`, `SaveBriefModal.jsx`, `Dockerfile`, `DEPLOY.md`, `.env.example`, `scripts/smoke.mjs`, and Playwright E2E tests (`e2e/briefready.spec.js`).

## Three Improvements for Round 3
1. **Client reply loop with version history**: Paste the client's answers to open questions, turn `Missing`/`Unclear` items into `Confirmed` using only verbatim quotes from the reply (passed through the same grounding validator), keep revision versions in session/brief state, show a clear diff of what changed, and flag newly introduced scope.
   - **Done when:** Pasting a client reply creates a new brief version, resolves matching `Missing`/`Unclear` decisions only with exact verified reply quotes, highlights changed fields and newly added scope items, and passes unit + E2E tests verifying zero unquoted assumptions.
2. **Shareable client questionnaire**: Generate a private, expiring, deletable, rate-limited link where the client can answer only the open questions in a clean no-login form, and let the builder review and import verified answers into the draft brief.
   - **Done when:** Saving open questions produces a token-gated `/q/:token` endpoint with 30-day expiry, rate limiting, and delete support; a client submits answers without signing in; and the builder can inspect and import quoted answers into the brief with Supertest + Playwright tests passing.
3. **Extractor accuracy benchmark**: Build a benchmark suite of 60+ labelled authored, realistic requests, measure field-level precision and recall, fix the top extraction failure modes, run the benchmark in automated tests, and publish the measured results honestly.
   - **Done when:** A versioned benchmark dataset of >=60 labelled requests runs in `npm test`, achieves at least **90% precision on Confirmed items** and at least **80% accuracy/F1 on fixed 12-decision detection** (with honest reporting of exact scores and any unmet threshold/failure modes in `README.md`), and enforces minimum regression thresholds.

## Known Limits
- Version history is stored in the browser only; saving it through the private link is on the roadmap.
- The client questionnaire expires after 1, 3, 7 or 14 days (default 7), not the 30 days first planned: a short default suits a one-off set of questions and keeps less client data on the server. The owner can still read and import answers for 7 days after expiry; then the row and its answers are deleted.
- Importing questionnaire answers into step 7 needs the browser where the questionnaire was created (the request and versions are stored there); in another browser the answers wait until the request is pasted.
- Questionnaires need the server database (migration 002). Without it the create button is disabled with the reason; the rest of the app works offline.
