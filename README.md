# BriefReady

- **Live App**: https://breifready-28cj.onrender.com
- **Repository**: https://github.com/hemanthreddy7132/breifready

**BriefReady** turns a messy client message (email, WhatsApp, Slack, or DM) into a verified, editable draft project brief—separating **Confirmed** facts from **Unclear** vague phrases and **Missing** decisions without ever inventing a requirement.

The core workflow runs **100% locally in the browser** with no sign-in and no database required. An additive **Node/Express backend + optional PostgreSQL database** adds server-side AI extraction and expiring private share links (`Save brief`) when enabled.

## Features
- **Zero-Login Core Workflow (Works Offline)**: Paste one request and view the original wording side-by-side with XSS-safe **Confirmed** (green) and **Unclear** (amber) highlights.
- **Exact Substring Grounding Validator**: Every Confirmed and Unclear item must match an exact case-insensitive substring of the pasted text (`N of N quotes verified`). Unverified items move to **Missing**.
- **Fixed 12-Decision Check**: Strictly marks `Deliverable`, `Platform`, `Number of pages or screens`, `Feature list`, `Deadline`, `Budget`, `Who supplies content`, `Design style`, `Hosting and domain`, `Users and roles`, `Definition of done`, and `Number of revisions` as **Confirmed** or **Missing**.
- **Editable Outputs & One-Click Copy**: Editable **Draft Brief** (unresolved fields read `"To be confirmed"`), **Deliverables Checklist** (Confirmed items only), and **Prioritized Client Questions** (blocking first).
- **Guided Options by Project Type**: Curated menus for `Website`, `Online store`, `Payment app with admin and KYC`, `Mobile app`, and `Dashboard` labeled **Suggested**, with ticked items isolated in **Chosen by user** and a live page/screen counter.
- **Client Reply Loop with Version History (steps 7–8, works offline)**: Paste the client's reply (one click for each sample). Proposed answers are shown as from → to with an exact quote from the **reply**, checked by the same validator; nothing changes until you accept. Contradictions are marked **Changed** with both quotes, **New scope** is flagged and accepted one by one, and unverifiable items are never applied. Each applied reply creates a version (V1 = original review); view any version read-only, restore one as a new version, compare two side by side, and copy a "What changed since version 1" summary. Versions stay in this browser (IndexedDB, localStorage fallback) with a "Delete all local data" button.
- **Shareable Client Questionnaire (step 6, needs the server database)**: "Create client questionnaire" turns the open questions (editable) into a private link with a title, an optional note and an expiry of 1, 3, 7 or 14 days. The client answers on any device with no login (skip any question, one submission); the owner link shows the status and answers and imports them into step 7 with one click, where they become quote-checked proposals that quote only the client's answers. Owner can reopen, revoke or delete. Tokens are 32 random bytes and only their SHA-256 hashes are stored. Endpoints: `POST /api/questionnaires`, `GET /api/q/:token`, `POST /api/q/:token/answers`, `GET/DELETE /api/owner/:token`, `POST /api/owner/:token/reopen|revoke`. Without a database the button is disabled with the reason and everything else works.
- **Optional AI Extraction (`POST /api/extract`)**: OFF by default; enabled only when `/api/health` reports a server-side `GEMINI_API_KEY` (Gemini is the only provider). Requires explicit user consent, runs with timeout + 1 retry, and passes every returned item through the shared grounding validator. Every failure (busy, too many requests, daily quota, timeout, unreadable answer, no connection) shows one line and leaves the rule-based review untouched.
- **Export**: download the brief, checklist and questions (with your edits) as one Markdown or plain-text file, made in the browser.
- **Made for free hosting and mistakes**: a "How it works" strip with a 60-second sample path; while a sleeping server wakes up the page says "Waking up the server, the core review already works" and retries by itself (client and owner pages too); a rendering error shows a recovery message with **Reload** instead of a white screen. Light and dark themes meet WCAG AA text contrast, with no sideways scrolling from 375 px up (checked by an e2e audit).
- **Optional Save Brief (`POST/GET/DELETE /api/briefs`, PostgreSQL)**: Enabled only when `/api/health` reports PostgreSQL is available. Saves edited brief + checklist (+ original text only if explicitly ticked) under an unguessable 32-byte random token that expires after 30 days, with a one-time link display and Delete button.

## How to Run Locally

### 1. Frontend Only (100% Local Mode — No Backend or DB Needed)
```bash
npm install
npm run dev
```

### 2. Full Stack (Frontend + Express Backend + Optional Postgres)
1. Copy `.env.example` to `.env` and adjust values if needed (never commit `.env`):
   - **Bash (macOS / Linux / Git Bash)**:
     ```bash
     cp .env.example .env
     ```
   - **PowerShell (Windows)**:
     ```powershell
     Copy-Item .env.example .env
     ```
2. *(Optional)* Start PostgreSQL locally via Docker or point `DATABASE_URL` in `.env` at an existing Postgres instance, then apply migrations:
   ```bash
   docker compose up -d postgres
   npm run migrate
   ```
3. Start both Vite and Express together:
   ```bash
   npm run dev:all
   ```
   - Frontend: `http://localhost:5173` (proxies `/api/*` to `http://127.0.0.1:8787`)
   - Backend API: `http://127.0.0.1:8787/api/health`

## Testing & Verification Commands
```bash
npm test          # Vitest unit, 14-fixture extractor, validator, and Supertest backend tests
npm run smoke     # Boots Express server and probes health, extract, and briefs endpoints
npm run build     # Builds production static bundle into dist/
npm run test:e2e  # Playwright end-to-end tests against the built dist/ bundle
npm run benchmark # Extractor accuracy benchmark (tuning report + held-out headline)
npm run check:docker # Fails if the build or server imports a file the Dockerfile does not copy
npm run test:pg   # Questionnaire API + 30-day brief cleanup on real PostgreSQL: needs TEST_DATABASE_URL (refuses if it equals DATABASE_URL)
```

## Extractor Accuracy (Stage 1 benchmark)
Measured on 62 **authored, realistic** requests (written and labelled by the AI coding agent, not real
clients), split 40 tuning / 22 held-out. The held-out split was evaluated once, after tuning stopped.
Full method, per-decision scores and every held-out failure: [benchmark/REPORT.md](benchmark/REPORT.md).

| Metric | Held-out (trust this) | Tuning | Always-Missing reference | Target |
| --- | --- | --- | --- | --- |
| 12-decision accuracy (primary) | **93.2%** | 98.3% | 72.0% | ≥ 80% |
| Confirmed-item precision | **95.5%** | 100.0% | n/a | ≥ 90% |
| 12-decision F1 | **85.1%** | 97.1% | 0% | ≥ 80% |

Weakest on held-out: Users & roles (F1 40.0%) and Content supply (F1 57.1%).

## Deployment
See [DEPLOY.md](file:///a:/tryhackme/DEPLOY.md) for static frontend hosting, Docker/VPS backend setup, HTTPS/CORS configuration, and PostgreSQL migration instructions. A production backend [Dockerfile](file:///a:/tryhackme/Dockerfile) is included.

## Roadmap (Round 3 Planned Improvements)
1. **Client reply loop with version history**: done in Stage 2 — steps 7 and 8 in the app; decisions in [DECISIONS.md](DECISIONS.md) section 9.
2. **Shareable client questionnaire**: done in Stage 3 — "Create client questionnaire" in step 6; decisions in [DECISIONS.md](DECISIONS.md) section 10, migration in [DEPLOY.md](DEPLOY.md) section 4.
3. **Extractor accuracy benchmark**: done in Stage 1 — see [Extractor Accuracy](#extractor-accuracy-stage-1-benchmark) and [benchmark/REPORT.md](benchmark/REPORT.md).

## Limitations
- **Rule-based English extraction**: The offline deterministic engine uses structured English patterns in `src/data/`; unusual phrasing defaults to `Missing` / `"To be confirmed"` rather than guessing.
- **Browser-only mode does not persist across reloads**: Reloading without using optional **Save brief** clears unsaved edits, except the client reply loop (request, versions and the reply draft), which is kept in this browser until you delete it.
- **Version history is per browser**: it is not included in the **Save brief** link and does not sync between devices.
- **Questionnaire import needs the same browser**: the owner link can be opened anywhere, but importing into step 7 needs the browser that holds the request (it is saved there when the questionnaire is created); elsewhere the answers wait in step 7 until the request is pasted.
- **AI Assist requires a server key**: When `GEMINI_API_KEY` is not set on the server, `/api/extract` returns `503` and the UI disables AI Assist cleanly.

## Disclosure of AI Tools Used
- **Antigravity AI coding assistant**: Used to design and build the React/Vite/Tailwind frontend, Express backend, PostgreSQL schema/migrations, automated tests (Vitest, Supertest, Playwright), and deployment/documentation files. All tests and builds were executed and verified locally.
- **Optional Runtime AI Layer**: Uses Gemini strictly server-side (`server/aiService.js`), off by default and gated behind explicit user consent and the local substring validator.
