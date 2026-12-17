# BriefReady — Round 3 submission

- **Live app**: https://breifready-28cj.onrender.com (free hosting: allow up to a minute on the first visit while the server wakes; the core review works at once)
- **Repository**: https://github.com/hemanthreddy7132/breifready (branch `master`; Round 3 work on `round3`)
- **Docs**: [README.md](README.md) · [ARCHITECTURE.md](ARCHITECTURE.md) · [TESTING.md](TESTING.md) · [ROADMAP.md](ROADMAP.md) · [CHANGELOG.md](CHANGELOG.md) · [DECISIONS.md](DECISIONS.md)

## 1. Complete feature list

**Core (no login, works in the browser without the server)**
- Paste one request, or one click on four samples; the original is shown with **Confirmed** (green) and **Unclear** (amber) highlights.
- Every Confirmed and Unclear item quotes the client exactly; a validator rejects any quote that is not an exact (case-insensitive) part of the text, and the header shows "N of N quotes verified".
- Vague words (modern, simple, ASAP, fast, …) are flagged Unclear; hedged, negated or asked values ("maybe", "we do not need", "Do you provide hosting?") are never Confirmed.
- The fixed 12-decision check: deliverable, platform, number of pages or screens, feature list, deadline, budget, who supplies content, design style, hosting and domain, users and roles, definition of done, number of revisions.
- Suggested options for five project types, kept apart as "Chosen by user", with a page/screen count.
- Editable draft brief ("To be confirmed" for open fields), deliverables checklist (Confirmed only) and one question per open decision, blocking first; one-click copy.
- **Client reply loop** (step 7) and **version history** (step 8), stored in this browser.
- **Export** of the brief, checklist and questions as Markdown or plain text.
- An in-app accuracy panel ("How accurate is the extractor?") showing the benchmark results.
- "How it works" strip with a 60-second sample path; light and dark themes.

**With the server**
- **Save brief** to a private link that expires after 30 days (original text only if ticked), with Delete.
- **Client questionnaire**: private client and owner links, 1–14 day expiry, answers imported into the reply loop.
- **Optional AI Assist** (Google Gemini, falling back to Groq), off by default, consent first naming both providers, every result validated whichever provider answers.

**Reliability**
- Cold start: "Waking up the server, the core review already works" with automatic retries; "Try again" if it never wakes.
- AI failures: one line per cause, rule-based result untouched.
- Error screen with **Reload** instead of a white screen.

## 2. Architecture and implementation summary

React 19 + Vite 6 + Tailwind CSS v4 single-page app with a rule engine in `src/engine/` that runs entirely in the browser; Express 5 API in `server/` that also serves the built app; optional PostgreSQL (Neon in production) and optional Gemini. One Render service built from the `Dockerfile`. The same quote validator (`src/engine/validator.js`) is used by the rule engine, the reply matcher, the client-side AI merge and the server's AI service. Diagrams, data model, sequences and security design: [ARCHITECTURE.md](ARCHITECTURE.md).

## 3. The three Round 3 improvements

### 3.1 Client reply loop with version history

- **What.** Paste the client's reply; BriefReady proposes updates (from → to) that each quote the **reply**, marks **Changed** answers (with both quotes) and **New scope**, and applies only what you accept. Each applied reply is a new version; versions can be viewed, compared, restored (as a new version) and summarised ("What changed since version 1").
- **Where.** `src/engine/replyMatcher.js`, `src/engine/versions.js`, `src/engine/localStore.js`, `src/components/ClientReply.jsx`, `src/components/VersionHistory.jsx`, `src/data/sampleReplies.js`.
- **Try it.** Click **Online Store Partial Spec** → in step 7 **Use sample client reply** → **Accept all verified answers** → **Apply … → create version 2** → in step 8 compare versions 1 and 2.
- **Tested.** `tests/replyLoop.test.js` (32 tests) and `e2e/replyLoop.spec.js` (5 tests: full flow, refresh mid-flow, double click and repeated reply, HTML shown as text, edge cases). Mutation check: removing quote re-verification fails the tests.
- **Numbers.** The sample reply yields 3 found answers; forged quotes read back from storage are dropped; a double click or the same reply twice creates exactly one version (e2e).

### 3.2 Shareable client questionnaire

- **What.** Turn the open questions into a private link; the client answers on any device without logging in (skip allowed, one submission); the owner link shows status and answers and imports them into step 7, where quotes must lie inside the client's answers. Reopen, revoke and delete.
- **Where.** `server/questionnaires.js`, `server/questionnaireStore.js`, `server/migrations/002_create_questionnaires.sql`, `src/components/QuestionnaireCreate.jsx`, `src/pages/ClientQuestionnaire.jsx`, `src/pages/OwnerQuestionnaire.jsx`, `src/engine/questionnaireReply.js`.
- **Try it.** Click a sample → step 6 **Create client questionnaire** → **Create link** → open the client link in a private window and answer → open the owner link → **Import answers into the reply loop**.
- **Tested.** `tests/questionnaires.test.js` (28, in-memory store), `tests/questionnaires.pg.test.js` (26 on real PostgreSQL), `tests/questionnaireReply.test.js` (16), `e2e/questionnaire.spec.js` (6) plus retention and cold-start cases in `e2e/stage4.spec.js`; live post-deploy smoke runs a create → view → submit → owner → revoke → delete round trip. Mutation checks: honeypot, second submission, decision-key leak, noindex header, owner token on the client route, unmasked import.
- **Numbers.** Tokens are 32 random bytes; only SHA-256 hashes are stored. Limits: 20 questionnaires per hour per IP, 10 submissions per 15 minutes per IP, answers up to 4,000 characters each, up to 30 questions.

### 3.3 Extractor accuracy benchmark

- **What.** 62 labelled requests, a seeded 40/22 tuning/held-out split fixed before tuning, a scorer, regression floors in `npm test`, and five extractor fixes (context guard; users & roles; features; app deliverables; INR budgets).
- **Where.** `benchmark/` (dataset, `LABELLING.md`, `run.mjs`, `split.mjs`, `REPORT.md`, `results.json`), `src/engine/contextGuard.js`, `src/engine/extractor.js`, `tests/benchmark.test.js`, `src/components/AccuracyPanel.jsx`.
- **Try it.** Open "How accurate is the extractor?" at the bottom of the app, or run `npm run benchmark`.
- **Tested.** `tests/benchmark.test.js` fails if a split drops below its floor or if `results.json` stops matching the scorer; `tests/benchmarkDataset.test.js` checks every gold quote; `tests/contextGuard.test.js` (19) and `tests/stage1Categories.test.js` (37).
- **Numbers (held-out, evaluated once).** Decision accuracy **93.2%** (target 80%; always-Missing would score 72.0%; before: 87.1%). Confirmed-item precision **95.5%** (target 90%; before: 79.7%). Decision F1 **85.1%** (target 80%; before: 74.8%), recall 77.0%. Assumption errors **0** (before: 13). Caveat: the requests and labels were written by the AI coding agent, and the first baseline run showed it some held-out failures before the split existed (disclosed in [benchmark/README.md](benchmark/README.md)).

## 4. Other improvements since Round 2

- **Tests restored.** The test suites, scripts and `.env.example` were removed on 12 Dec 2026 (`da758ef`, `904cfec`) and restored on 17 Dec (`5b07e00`); the suite has grown to 256 Vitest + 9 node + 35 real-PostgreSQL + 39 Playwright tests.
- **Client questions.** One question per open decision with simpler priorities, and both meanings of "fast" asked.
- **Contrast and dark mode.** An automated audit in both themes and three widths found and fixed placeholder, badge, button and client-page contrast below WCAG AA; client and owner pages now follow dark mode without a light flash.
- **Export** to Markdown and plain text.
- **Error screen** with Reload instead of a white screen.
- **Cold start** handling with automatic retries.
- **AI failure messages** with the rule-based result kept; a non-JSON reply is no longer treated as "nothing found".
- **OpenAI path removed** (never tested live). Stage 7 then added **Groq** as a second, live-verified provider behind Gemini (below).
- **Docker check.** `npm run check:docker` catches a file the build imports but the Dockerfile does not copy (the cause of a failed deploy, `8df1047`).
- **Self-audit fixes (Stage 6).** A judge-style pass on the live site found that a typed request and a client's unsent answers were lost on refresh, and that the two dialogs ignored the keyboard (no focus, no Escape, no Tab trap). All fixed and covered by `e2e/stage6.spec.js`; drafts live in the browser tab only. Saved-brief tokens are now hashed (migration 003) and the project has an MIT `LICENSE`.
- **No click lost to a refresh.** Reply-loop saves wait 250 ms (and IndexedDB writes are asynchronous), so a refresh right after a click could lose it. Pending saves are now written synchronously to localStorage on `pagehide` and when the tab is hidden, read first on the next load, and replaced by the next normal save; tested by reloading immediately after the click (`e2e/flush.spec.js`).
- **AI provider fallback (Stage 7).** `AI_PROVIDERS` tries Google Gemini, then Groq (`openai/gpt-oss-120b`), moving on after a 503, 429, timeout, network error or non-JSON answer, within about 19 s in total. Every provider's answer passes the same JSON parsing and quote validator; the daily cap counts every provider call; the consent dialog names the providers. Verified live with real keys, including a forced fallback (DECISIONS.md section 12).
- **Production build fix.** A local `.env` with `NODE_ENV=development` made Vite bundle development React; builds are now always production builds.

## 5. Changes from the original plan, and why

- **Version history lives in the browser**, not in the saved brief. It keeps client replies off the server and needed no schema change; saving it through the private link is on the roadmap.
- **Questionnaire expiry is 1, 3, 7 or 14 days (default 7), not 30.** A short default suits a one-off set of questions and keeps less client data on the server; the owner can still read answers for 7 days after expiry.
- **Tokens are hashed** (not in the original plan): questionnaire tokens from the start, and saved-brief tokens through migration 003, which keeps every existing link working. A database leak does not reveal working links.
- **Benchmark target metric.** Accuracy became the primary metric (F1 and precision secondary) because about 71% of labels are Missing; the always-Missing reference is printed next to it so the number cannot look better than it is.
- **Approximate budgets are Unclear.** An older test required "around 3k USD" to be Confirmed; the labelling rule won and the change is recorded in DECISIONS.md section 8.
- **OpenAI dropped, Groq added.** The plan allowed Gemini or OpenAI; the OpenAI path was never tested live, so it was removed. After Gemini's free tier failed live several times, Groq was added as a fallback (a deliberate exception to the feature freeze, DECISIONS.md section 12); its model is `openai/gpt-oss-120b` because the key offers no Llama 3.3 70B model.
- **Round 2 change, kept:** the planned single serverless proxy became an Express API with optional PostgreSQL, so saving and questionnaires could exist; the core still runs fully in the browser.

## 6. Known issues and limitations

- English-only rule extraction; held-out recall is 77%, weakest on users & roles and content supply. The Stage 6 audit also found plainly stated facts it misses: "Timeline 6 months" (no deadline found), "an app for dog walkers" (no deliverable found), and named user groups such as "Trainers can assign plans". These are left for new labelled examples rather than tuned in after the fact.
- Benchmark data written and labelled by the AI agent, not independently.
- Version history is per browser; questionnaire import needs the browser that holds the request.
- Tested in Chromium only; no screen-reader pass.
- Free hosting sleeps; the first request can take up to a minute.

## 7. Links

- Live: https://breifready-28cj.onrender.com
- Repository: https://github.com/hemanthreddy7132/breifready
