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
- **Optional AI Extraction (`POST /api/extract`)**: OFF by default; enabled only when `/api/health` reports a server-side `GEMINI_API_KEY` or `OPENAI_API_KEY`. Requires explicit user consent, runs with timeout + 1 retry, and passes every returned item through the shared grounding validator.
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
1. **Client reply loop with version history**: Paste client replies to turn `Missing`/`Unclear` items into `Confirmed` using verified reply quotes, view version diffs, and flag new scope.
2. **Shareable client questionnaire**: Private, expiring, deletable, rate-limited no-login link for clients to answer open questions and import answers into the brief.
3. **Extractor accuracy benchmark**: done in Stage 1 — see [Extractor Accuracy](#extractor-accuracy-stage-1-benchmark) and [benchmark/REPORT.md](benchmark/REPORT.md).

## Limitations
- **Rule-based English extraction**: The offline deterministic engine uses structured English patterns in `src/data/`; unusual phrasing defaults to `Missing` / `"To be confirmed"` rather than guessing.
- **Browser-only mode does not persist across reloads**: Reloading without using optional **Save brief** clears unsaved edits.
- **AI Assist requires a server key**: When neither `GEMINI_API_KEY` nor `OPENAI_API_KEY` is set on the server, `/api/extract` returns `503` and the UI disables AI Assist cleanly.

## Disclosure of AI Tools Used
- **Antigravity AI coding assistant**: Used to design and build the React/Vite/Tailwind frontend, Express backend, PostgreSQL schema/migrations, automated tests (Vitest, Supertest, Playwright), and deployment/documentation files. All tests and builds were executed and verified locally.
- **Optional Runtime AI Layer**: Supports Gemini or OpenAI strictly server-side (`server/aiService.js`), off by default and gated behind explicit user consent and the local substring validator.
