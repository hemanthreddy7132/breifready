# Changelog

Round 3 changes, newest first. Dates are commit dates; hashes refer to the `round3` branch. All stages are merged into `master` and deployed.

## 17 Dec 2026 — Stage 7: AI provider fallback (deployed; `a5c1f6d`)
- `AI_PROVIDERS` (e.g. `gemini,groq`): providers tried in order, each with its own key and model; one without a key is skipped. Falls back on 503, 429, timeout, network error or non-JSON output; 9 s per provider when another follows, 19 s in total; the browser waits 25 s.
- Same strict JSON parsing and quote validator for every provider; the response names the provider and model.
- Daily cap counts every provider call; health reports each provider, probed at most once per TTL.
- Consent dialog and README name every configured provider.
- Groq model `openai/gpt-oss-120b`: no Llama 3.3 70B model is offered to the key (DECISIONS.md section 12).
- Fix: text typed before the startup restore finished, or right before a refresh, is now saved.
- Tests: 256 Vitest + 9 node + 35 real-PostgreSQL + 39 Playwright.
- Live after deploy: smoke passed with Groq answering while Gemini timed out on production. Final docs pass afterwards; then a full freeze.

## 17 Dec 2026 — Stage 6: self-audit fixes (deployed; migration 003, `ebfb4a7`, `e085d6d`, `edadd05`)
- **Saved-brief tokens hashed.** Migration 003 adds `briefs.token_hash` (SHA-256), backfills it, and fills it by trigger for rows the previous release writes; the server stores only the hash and re-checks it in constant time. Existing links keep working. DEPLOY.md section 5 has the command, checks and rollback.
- **MIT licence** added (`LICENSE`).
- **Typed request survives a refresh** (this browser tab only); "Start fresh" on the error screen removes it, so a draft cannot cause a crash loop.
- **Client's unsent questionnaire answers survive a refresh** (their tab only) and are dropped once sent; the privacy line says so.
- **Dialogs work from the keyboard.** Save brief and AI consent take focus, trap Tab, close on Escape and return focus.
- **"5-page website" is an explicit page count** (digit-hyphen form, like the existing "one-page" rule). Benchmark unchanged on both splits.
- **Request box** has a visible focus ring.
- **No click lost to an immediate refresh.** Pending reply-loop saves are flushed synchronously to localStorage on `pagehide` / hidden tab (`briefready.replyLoop.v1.flush`, read first on reload, removed by the next save).
- Tests: 231 Vitest + 9 node + 35 real-PostgreSQL + 37 Playwright.

## 17 Dec 2026 — Stage 5: documentation (docs only)
- README, ARCHITECTURE (diagrams, data model, sequences, security, fallbacks, trade-offs), TESTING (final counts, benchmark, mutation checks, audit, gaps), SUBMISSION (Round 3 structure), ROADMAP and this changelog. DEPLOY.md updated for Render + Neon.

## 17 Dec 2026 — Stage 4: reliability and usability (deployed)
- Removed the OpenAI path (Groq was added later, in Stage 7). AI errors carry a `kind` (`0a0919b`).
- Error screen with Reload instead of a white screen; cold-start banner with automatic retries and "Try again"; one-line AI failure messages that keep the rule-based result; "How it works" strip; retention stated the same way in the create panel, next to the links, on the client form and on the owner view (`c9056b0`, `823b80b`).
- Export of the brief, checklist and questions as Markdown or plain text (`7684579`).
- 30-day brief expiry tested on real PostgreSQL rows (`c3fc996`).
- Builds are always production builds, even with `NODE_ENV=development` in `.env` (`ccaf4f3`).
- Contrast fixes in both themes, client and owner pages follow dark mode with no light flash, per-button export guard, non-JSON AI replies reported as unreadable (`ee341d5`).
- Stage 4 Playwright journeys and a UI audit in light and dark at 375/768/1280 px (`506937a`).

## 17 Dec 2026 — Stage 3: shareable client questionnaire (deployed; migration 002)
- Migration 002 (`questionnaires`, `questionnaire_answers`) and the questionnaire API with hashed tokens, rate limits, honeypot and noindex (`7b61b01`).
- Import format; quotes from imported answers must lie inside the client's answers (`9b30f68`).
- Create panel, client form, owner view and import into step 7 (`22cefd2`).
- Docs, migration instructions, post-deploy smoke round trip, TESTING.md (`cf762e2`).

## 17 Dec 2026 — Stage 2: client reply loop and version history (deployed)
- Reply matcher, version engine and browser store (`efc6589`); steps 7 and 8 in the UI (`22b0c18`).
- `npm run check:docker` (`374b8e3`); docs (`a5507f3`, `3cba4f9`).

## 17 Dec 2026 — Stage 1: extractor accuracy benchmark
- 62-request labelled dataset and labelling rules (`4bbf71e`); scorer, baseline and floors (`5aaa000`); seeded tuning/held-out split (`73b9adb`); label fixes v1.1.0 (`99c971f`); accuracy as primary metric (`eadecf5`).
- Context guard for hedged, negated and asked values (`df27502`); approximate budgets Unclear (`8a185de`); users & roles, features, app deliverables and INR budgets (`6cc0351`).
- Final held-out run, REPORT.md and results.json (`12f9356`); in-app accuracy panel (`8df1047`); Docker fix for that panel (`d4775c4`).

## 17 Dec 2026 — Before Stage 1
- One client question per open decision with simpler priorities (`6654515`); both meanings of "fast" (`2387e09`).
- Restored the test suites, scripts and `.env.example` removed on 12 Dec (`5b07e00`).
- Recorded the dev-only Vitest audit findings (`583abdb`).

## 12 Dec 2026
- Test suites, scripts, unused test dependencies and `.env.example` removed (`da758ef`, `904cfec`); restored on 17 Dec.
