# BriefReady — Hackathon Submission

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
| Improvement 1: Quote grounding validator + `"N of N quotes verified"` | Completed | `src/engine/validator.js`, `Header.jsx`, `ExtractionReview.jsx` |
| Improvement 2: Guided options by 5 project types + `"Chosen by user"` + page/screen count | Completed | `src/data/optionMenus.js`, `projectDetector.js`, `GuidedOptions.jsx` |
| Improvement 3: Optional AI extraction layer (OFF by default, consent, server-side key, validator-gated) | Completed | `server/aiService.js`, `AiConsentModal.jsx`, `src/api/client.js` |
| Security: untrusted text escaped, no HTML injection, zero hardcoded secrets | Completed | `sanitize.js`, `helmet`, restricted `cors`, `express-rate-limit` |
| Additive Backend API + Optional PostgreSQL `"Save brief"` (30-day TTL) | Completed | `server/app.js`, `server/db.js`, `server/migrations/001_create_briefs.sql` |

## Completed Features (Full Stack)
- **Express API (`/server`)**: `GET /api/health`, `POST /api/extract`, `POST /api/briefs`, `GET /api/briefs/:token`, `DELETE /api/briefs/:token`.
- **Security Controls**: `helmet` headers, origin-restricted `cors` (`ALLOWED_ORIGINS`), JSON payload limit (`JSON_BODY_LIMIT`), strict field/type/length validation (`server/validation.js`), general and stricter `/api/extract` rate limiters (`express-rate-limit`), parameterized SQL queries (`$1`, `$2`, ...), consistent `{ error, code }` responses, privacy-safe request logging (never logs request text, brief content, or tokens), and graceful `SIGINT`/`SIGTERM` shutdown.
- **PostgreSQL Optional Persistence**: Migration `001_create_briefs.sql` (`briefs` table with indexes on `token` and `expires_at`), 32-byte `base64url` tokens, 30-day expiry with periodic cleanup job (`cleanupExpiredBriefs`), `docker-compose.yml`, and graceful `503 DB_UNAVAILABLE` handling when Postgres is down.
- **Frontend Connectivity**: Centralized `src/api/client.js` using `VITE_API_BASE_URL`, backend health pill in header, feature availability gating for **AI Assist** and **Save brief** (disabled with clear explanations when unavailable), consent notice + optional original-request checkbox (unchecked by default), one-time private share link banner with **Copy Link** and **Delete**, and `?brief=<token>` loading.
- **Deployment Readiness**: Production backend `Dockerfile`, `.dockerignore`, `.env.example`, and `DEPLOY.md`.

## Technology and Implementation Details
- **Frontend**: React 19, Vite 6, Tailwind CSS v4, zero external UI component libraries.
- **Backend**: Node.js 20+ ESM, Express 5, `helmet`, `cors`, `express-rate-limit`, `pg`, `dotenv`.
- **Shared Grounding Validator**: `server/aiService.js` imports `validateItems` directly from `src/engine/validator.js` so server-side AI proposals undergo the exact same case-insensitive verbatim substring check as local rules.
- **Tests**: Vitest (`tests/extractor.test.js`, `tests/validator.test.js`), Supertest (`tests/backend.test.js`), Playwright (`e2e/briefready.spec.js`), and `scripts/smoke.mjs`.

## Changes from the Original Plan
1. **Added Express Backend & Optional PostgreSQL Database (`/server`, `docker-compose.yml`, `server/migrations/`)**:
   - **Why**: The original `PLAN.md` included only a minimal `api/extract.js` proxy. We upgraded `/server` into a full Express API (`server/app.js`, `server/index.js`, `server/config.js`, `server/validation.js`, `server/db.js`, `server/aiService.js`) to provide proper production security (`helmet`, CORS allowlist, body limits, rate limiting, privacy-preserving logging), model timeout + retry + shared validator enforcement, and optional `"Save brief"` share links.
   - **Core Resilience**: The core brief-building workflow still runs **100% locally in the browser** with the backend and database completely OFF. Backend and Postgres features are strictly additive: `/api/health` gates **AI Assist** and **Save brief**, and any offline/5xx/timeout response falls back cleanly to local mode.
   - **What Is Stored and For How Long**: Nothing is stored automatically. Only when the user clicks **Save brief** and confirms the consent notice does the server store the edited brief JSON, checklist JSON, questions JSON, and—only if the user explicitly ticks the unchecked-by-default checkbox—the original pasted text, keyed by a random 256-bit token. Records automatically expire after **30 days** (`expires_at`), can be deleted immediately via `DELETE /api/briefs/:token`, and expired rows are purged by a periodic cleanup job.
2. **Added Centralized Frontend API Client & Deployment Artifacts**:
   - Added `src/api/client.js`, `SaveBriefModal.jsx`, `Dockerfile`, `DEPLOY.md`, `.env.example`, `scripts/smoke.mjs`, and Playwright E2E tests (`e2e/briefready.spec.js`).

## The Three Improvements for Round 3
1. **Quote Grounding Validator (`src/engine/validator.js`)**: Verifies every `Confirmed`/`Unclear` quote against the input text (and runs on AI proposals server-side and client-side), downgrading unverified claims to `Missing` with a live `"N of N quotes verified"` indicator.
2. **Guided Options by Project Type (`src/components/GuidedOptions.jsx`)**: Curated **Suggested** menus across 5 project types (`Website`, `Online store`, `Payment app with admin and KYC`, `Mobile app`, `Dashboard`) isolated in **Chosen by user** with a live count of chosen pages/screens.
3. **Optional AI Extraction Layer (`server/aiService.js`, `src/api/client.js`)**: OFF by default, health-gated, consent-prompted, timeout + 1-retry protected, strict JSON schema checked, and fallback-safe.
