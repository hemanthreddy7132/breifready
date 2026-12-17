# BriefReady

Turn one messy client request into a brief you can quote back to the client, then keep it up to date as the client answers.

- **Live app**: https://breifready-28cj.onrender.com (free hosting: the first visit after a quiet period can take up to a minute while the server wakes; the core review works immediately)
- **Repository**: https://github.com/hemanthreddy7132/breifready
- More detail: [ARCHITECTURE.md](ARCHITECTURE.md) · [TESTING.md](TESTING.md) · [SUBMISSION.md](SUBMISSION.md) · [ROADMAP.md](ROADMAP.md) · [CHANGELOG.md](CHANGELOG.md) · [DECISIONS.md](DECISIONS.md) · [DEPLOY.md](DEPLOY.md) · [benchmark/](benchmark/README.md)

## What it is and who it is for

Freelancers, small agencies and anyone who receives project requests by email or chat ("we need a modern website ASAP, something simple…"). BriefReady separates what the client **actually said** from what is **unclear** or **missing**, and every fact it shows quotes the client's own words. Nothing is invented: a quote that is not an exact part of the text is rejected by a validator.

It works without an account. The core review runs entirely in the browser; a small server adds optional extras (private links, client questionnaires, optional AI).

## The 8-step flow

| Step | What you do | What you get |
|---|---|---|
| 1. Paste the request | Paste one email or message, or click a sample | Character count; optional AI Assist (off by default) |
| 2. Review | Read the highlighted original | **Confirmed** (green) and **Unclear** (amber) quotes, the fixed **12-decision check** (Confirmed or Missing), "N of N quotes verified" |
| 3. Suggested options | Tick options for the detected project type (website, online store, payment app with admin and KYC, mobile app, dashboard) | Ticked items listed as "Chosen by user", never mixed with what the client said |
| 4. Draft brief | Edit any field | Unresolved fields read "To be confirmed" |
| 5. Deliverables checklist | Edit, tick, add | Built from Confirmed details only |
| 6. Questions for the client | Edit, copy, or **create a client questionnaire** link | One question per open decision, blocking first |
| 7. Paste the client's reply | Paste the reply (or import questionnaire answers) | Proposed updates, each quoting the reply; **Changed** and **New scope** flagged; nothing applies until you accept |
| 8. Version history | Compare, restore, copy "what changed" | One version per applied reply, kept in this browser |

You can also **download** steps 4–6 as a multi-page **PDF**, Markdown, or plain text, and **save** a brief to a private link that expires after 30 days.

## Round 3 Major Features

In addition to the core 8-step workflow and the three Round 2 commitments (client reply loop with version history, shareable client questionnaire, and extractor accuracy benchmark), BriefReady includes seven integrated collaboration and risk-control features:

1. **Scope Change Analysis** (`src/engine/scopeAnalysis.js`, `src/components/ScopeChangePanel.jsx`): Compares Version 1 against later versions or any newly pasted client message, highlights added/modified/removed requirements with exact before-and-after quotes, flags factual scope-creep signals (without inventing cost or time estimates), and tracks freelancer acknowledgements.
2. **Conflict Detection** (`src/engine/conflictDetector.js`, `src/components/ConflictDetectorPanel.jsx`): Detects contradictory client statements (budgets, timelines, page/revision quantities, competing platforms, login/role contradictions, and affirmative vs. negated features), shows both exact quotes with an explanation, and lets the freelancer choose Statement A, choose Statement B, or flag for client clarification without ever guessing automatically.
3. **Professional Multi-Page PDF Export** (`src/engine/pdfExport.js`, `src/components/ExportBar.jsx`): Generates a branded, multi-page `.pdf` brief directly in the browser (lazy-loaded via `pdf-lib`) including confirmed/unclear/missing requirements, deliverables checklist, open questions, approval status, version history, and page numbers.
4. **Client Approval Workflow** (`server/cloudProjects.js`, `src/pages/ClientWorkspace.jsx`): Clients review the exact brief version via a token-gated link and either **Approve** or **Request Clarification** with full approval history and freelancer notifications. Updating the brief to a new version automatically resets approval to pending so changes require fresh sign-off.
5. **Cloud Version History** (`server/migrations/004_create_cloud_projects.sql`, `server/cloudProjectStore.js`, `src/components/CloudSyncPanel.jsx`): Optional PostgreSQL-backed sync for version chains, manual edits, and client responses with optimistic concurrency control (`409 VERSION_CONFLICT` protection) and SHA-256 hashed 32-byte tokens.
6. **Client Live Workspace** (`/workspace/:clientToken`, `src/pages/ClientWorkspace.jsx`): Responsive client-facing page showing current brief status, confirmed scope, deliverables, freelancer progress updates, open questions (with direct answer submission importable into Step 7), and approval controls — strictly isolating private freelancer notes and owner controls.
7. **Secure Device Pairing** (`/pair`, `src/pages/PairDevice.jsx`, `src/components/CloudSyncPanel.jsx`): QR-code and short-lived (5-minute) 6-digit pairing codes with brute-force rate limiting, explicit owner approval/denial, revocable per-device tokens, and instant device revocation.

## Try it in 60 seconds (for judges)

1. Open the live app and click **Online Store Partial Spec** (or the "Try it in 60 seconds" button in the "How it works" strip).
2. Look at step 2: every green or amber item quotes the request; the 12-decision check shows what is still Missing.
3. In step 7, click **Use sample client reply**: answers appear as proposals with quotes from the reply. Click **Accept all verified answers** (items marked Changed or New scope wait for your own choice), then **Apply … → create version 2**.
4. In step 8, compare version 1 and version 2 and click **Copy "What changed" summary**.
5. Optional: in step 6 click **Create client questionnaire**, open the client link in a private window, answer, then use **Import answers into the reply loop** on the owner link.

## Run it locally

Requirements: Node.js 20 or newer and npm. PostgreSQL and AI keys (Gemini, Groq) are optional.

PowerShell (Windows):

```powershell
git clone https://github.com/hemanthreddy7132/breifready.git
cd breifready
npm ci
Copy-Item .env.example .env
npm run dev:all
```

bash (macOS, Linux, Git Bash):

```bash
git clone https://github.com/hemanthreddy7132/breifready.git
cd breifready
npm ci
cp .env.example .env
npm run dev:all
```

Open http://localhost:5173. The API runs on http://127.0.0.1:8787 (Vite forwards `/api`). Without a database the header says "Backend: Online (Core only)": saving and questionnaires are disabled with a reason and everything else works. The copied `.env` points `DATABASE_URL` at the Docker database below; until that runs, the server logs a warning (for example `28P01`, wrong password, if another PostgreSQL already uses port 5432) and starts in Core only. To run without any database, empty `DATABASE_URL` in `.env`. `npm run dev` alone starts only the frontend; the app then runs in local mode.

**Optional database** (Docker): `docker compose up -d postgres` starts PostgreSQL 16 on port 5432 with the user, password and database that `.env.example` already points to (stop or re-port any other PostgreSQL on 5432 first, or point `DATABASE_URL` at your own server). The server applies every migration in `server/migrations/` at start-up; `npm run migrate` applies them on demand.

**Optional AI**: put a Google AI Studio key in `GEMINI_API_KEY` and/or a Groq key in `GROQ_API_KEY` in `.env` (server only; never in a `VITE_` variable). `AI_PROVIDERS` sets the order they are tried in. `npm run ai:live` makes one real call to each provider that has a key and prints only the outcome.

### Environment variables

All are read by the server (`server/config.js`) except `VITE_API_BASE_URL`, which is read by the frontend build.

| Variable | Default | Purpose |
|---|---|---|
| `PORT` / `HOST` | `8787` / `0.0.0.0` | Where the server listens |
| `NODE_ENV` | `development` | `production` requires `DATABASE_URL` and allowed origins |
| `ALLOWED_ORIGINS` | localhost ports 5173 and 4173 outside production | Comma-separated CORS allowlist; required in production unless `RENDER_EXTERNAL_URL` is set |
| `RENDER_EXTERNAL_URL` | set by Render | Added to the allowlist automatically |
| `DATABASE_URL` | empty | PostgreSQL connection string; enables Save brief and questionnaires |
| `AI_PROVIDERS` | `gemini` | AI providers in the order they are tried (`gemini`, `groq`); a provider without a key is skipped |
| `GEMINI_API_KEY` | empty | Key for Google Gemini (optional AI extraction) |
| `GEMINI_MODEL` / `GEMINI_FALLBACK_MODEL` | `gemini-flash-lite-latest` / `gemini-flash-latest` | Primary model, and the Gemini model tried when the primary is busy (empty = no fallback model) |
| `GROQ_API_KEY` / `GROQ_MODEL` | empty / `openai/gpt-oss-120b` | Key and model for Groq |
| `AI_TIMEOUT_MS` | `8000` | Timeout per AI call |
| `AI_PROVIDER_TIMEOUT_MS` | `9000` | Most time one provider gets when another provider follows it |
| `AI_TOTAL_TIMEOUT_MS` | `19000` | Most time the whole provider chain gets |
| `AI_HEALTH_TTL_MS` | `600000` | How long a successful AI health probe is cached (per provider; 30 s after a failure) |
| `AI_DAILY_CAP` | `200` | AI provider calls per UTC day, all providers together (a request that falls back counts each provider it called) |
| `JSON_BODY_LIMIT` / `MAX_REQUEST_CHARS` | `100kb` / `25000` | Request size limits |
| `RATE_LIMIT_WINDOW_MS` / `RATE_LIMIT_GENERAL_MAX` / `RATE_LIMIT_EXTRACT_MAX` | `60000` / `120` / `10` | Per-IP limits for all API calls and for AI extraction |
| `BRIEF_TTL_DAYS` | `30` | Saved brief lifetime |
| `CLEANUP_INTERVAL_MS` | `3600000` | How often expired rows are deleted |
| `QN_CREATE_WINDOW_MS` / `QN_CREATE_PER_IP` / `QN_CREATE_GLOBAL` | `3600000` / `20` / `300` | Questionnaire creation limits |
| `QN_SUBMIT_WINDOW_MS` / `QN_SUBMIT_PER_IP` / `QN_SUBMIT_GLOBAL` | `900000` / `10` / `300` | Answer submission limits |
| `QN_ANSWERS_BODY_LIMIT` | `512kb` | Size limit for submitted answers |
| `QN_RETENTION_DAYS` | `7` | Days the owner can still read answers after the link expires |
| `APP_VERSION` | `1.0.0` | Reported by `/api/health` |
| `VITE_API_BASE_URL` | empty | Leave empty: the frontend calls `/api` on its own origin |

## Tests and checks

Most checks must not see real secrets. Blank them for the session first, because `.env` never overrides a variable that is already set:

```powershell
$env:DATABASE_URL=''; $env:GEMINI_API_KEY=''; $env:GROQ_API_KEY=''
```

```bash
export DATABASE_URL= GEMINI_API_KEY= GROQ_API_KEY=
```

| Command | What it does |
|---|---|
| `npm test` | Vitest (256 tests) and node:test (9 tests): extractor, context guard, validator, benchmark floors, reply loop, questionnaire API on an in-memory store, backend, AI failure handling, export, error screen, cold-start retries, Docker context |
| `npm run test:pg` | The questionnaire API, the 30-day brief cleanup and migration 003 (hashed brief tokens) on **real PostgreSQL** (35 tests). Needs `TEST_DATABASE_URL` pointing to a throwaway database; refuses to run if it equals `DATABASE_URL` |
| `npm run build` then `npm run test:e2e` | Playwright (39 tests) on the built app. First time only: `npx playwright install chromium` |
| `npm run benchmark` | Extractor accuracy on the tuning split, plus held-out headline numbers |
| `npm run smoke` | Starts the server without a database and probes every endpoint |
| `npm run check:docker` | Fails if the build or the server imports a file the Dockerfile does not copy |
| `npm run smoke:deploy -- <url>` | Checks a deployed copy, including a full questionnaire round trip |

[TESTING.md](TESTING.md) has the exact results, how to start a throwaway PostgreSQL, and what is not covered.

## Deploy (Render + Neon)

The live app is one Render **Web Service** built from the `Dockerfile` (frontend built into `dist/`, served by the same Express server as `/api`), with a **Neon** PostgreSQL database.

1. Create a Neon project and copy its connection string (it includes `sslmode=require`; keep it).
2. On Render: **New → Web Service**, connect the repository, choose the Docker runtime, health check path `/api/health`.
3. Environment: `DATABASE_URL` (Neon string), optionally `GEMINI_API_KEY`, `GROQ_API_KEY` and `AI_PROVIDERS`. `NODE_ENV=production` is set by the Dockerfile; `RENDER_EXTERNAL_URL` is set by Render and allowed by CORS.
4. **Migrations**: the server applies `server/migrations/*.sql` in order at every start (each statement is `IF NOT EXISTS`, so repeats are harmless). To apply one before a deploy, run it with `psql` against the database (see [DEPLOY.md](DEPLOY.md), section 4).
5. After the deploy: `npm run smoke:deploy -- https://<your-service>.onrender.com`.

[DEPLOY.md](DEPLOY.md) also covers a plain Docker host.

## Security and privacy

- **Nothing is invented.** Every Confirmed or Unclear item must be an exact (case-insensitive) part of the text it came from; AI proposals and reply answers pass the same validator.
- **Untrusted text is never HTML.** Requests, replies and answers are rendered as text; tests check that `<script>` in a reply is shown, not run.
- **Local first.** The review, the reply loop and version history stay in the browser (IndexedDB, falling back to localStorage) until you delete them ("Delete all local data"). A request you are typing, and a client's unsent questionnaire answers, are kept in that browser tab only (sessionStorage) so a refresh does not lose them; closing the tab drops them.
- **Stored on the server only when you ask:** a saved brief (brief, checklist, questions, and the original text only if you tick that box) for 30 days; a questionnaire (title, note, questions) and its answers until 7 days after the link expires. Expired rows are deleted by an hourly cleanup.
- **Tokens:** 32 random bytes. Saved-brief and questionnaire tokens are stored only as SHA-256 hashes and re-checked in constant time, so a copy of the database does not reveal working links. Any unknown or malformed questionnaire token gets the same 404, so a guess reveals nothing.
- **Server hardening:** `helmet` headers (including a Content-Security-Policy that blocks inline scripts), CORS allowlist, per-IP and global rate limits, body size limits, a honeypot field on the client form. Request logs contain method, path with tokens masked, status and time: never request text, replies or answers.
- **Private pages** (`/q/…`, `/owner/…`) are sent with `noindex`, `no-store` and `no-referrer`, and `robots.txt` disallows them.
- **AI is opt-in.** Off by default, enabled only after a consent dialog, and only if the server has a key. The server tries the configured providers in order (`AI_PROVIDERS`: **Google Gemini**, then **Groq**), so the text you send may go to whichever of them answers, and to more than one if the first is busy or fails; the consent dialog names the providers configured on that server. On unpaid API tiers a provider may keep or use that content under its own terms (Google's terms allow it to improve its products), so do not send confidential requests through AI Assist on a free key. Whatever answers, its output goes through the same strict JSON parsing and quote validator.

## Known limitations

- The rule-based extractor understands common English phrasing only; unusual wording is left Missing or "To be confirmed" rather than guessed. Held-out recall is 77% (precision 95%); Users & roles and content supply are the weakest decisions.
- The benchmark data was written and labelled by the AI coding agent, not by independent people (see [benchmark/README.md](benchmark/README.md)).
- Version history lives in one browser; it is not part of the Save brief link and does not sync between devices.
- Importing questionnaire answers into step 7 needs the browser that holds the request; elsewhere the answers wait in step 7 until the request is pasted.
- Questionnaires and saving need the database; without it those buttons are disabled with the reason.
- The free host sleeps when idle; the first request can take up to a minute.

## AI tools used

- **Coding agent.** Round 3 (all commits on 17 Dec 2026) was written with **Claude Code** (model Claude Opus 5.5); those commits carry a `Co-Authored-By` line. The Round 1–2 code (commits up to 12 Dec 2026) was built with the **Antigravity** AI coding assistant, as disclosed in the Round 2 README (commit `a3ef014`). The benchmark requests and labels were also authored by the agent.
- **At runtime.** Optional AI extraction calls **Google Gemini**, falling back to **Groq** (model `openai/gpt-oss-120b`), from the server (`server/aiService.js`); it is off by default and every result goes through the quote validator.

## Licence notes

- BriefReady is released under the **MIT License**, Copyright (c) 2026 Ragipindi Hemanth Reddy: see [LICENSE](LICENSE).
- Direct dependencies are MIT (React, Express, Vite, Tailwind CSS, Vitest, `pg`, `helmet`, `cors`, `express-rate-limit`, `concurrently`, `supertest`), BSD-2-Clause (`dotenv`) and Apache-2.0 (Playwright).
- Sample requests, sample replies and the benchmark dataset were written for this project.
