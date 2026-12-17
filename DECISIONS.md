# BriefReady — Engineering & Product Decisions

This document logs autonomous decisions made during the build so judges and maintainers can see the reasoning behind every trade-off.

## 1. Language & Dependency Minimalism
- **Decision**: Use plain modern JavaScript (ESM + React 19 + Vite + Tailwind CSS v4 + Vitest + Playwright) for the SPA, paired with minimal, battle-tested Express middleware (`express`, `helmet`, `cors`, `express-rate-limit`, `pg`, `dotenv`) for the additive backend.
- **Reason**: Keeps licensing crystal-clear, static build fast and small, and every security/validation layer easy to audit.

## 2. Deterministic Rule Engine vs. Unbounded Regex
- **Decision**: Split pasted client requests into clauses/sentences cleanly only on true sentence punctuation (`\.(?=\s|$)`) so framework names (`Next.js`), version standards (`WCAG 2.1`), and domains (`payflow.example.com`) stay intact, and apply structured pattern matchers loaded from separate data files (`src/data/vagueWords.js`, `src/data/decisionList.js`, `src/data/optionMenus.js`).
- **Reason**: Satisfies the requirement to keep rule data in separate editable files, guarantees deterministic offline execution in the browser with zero secrets, and ensures every extracted `Confirmed` and `Unclear` quote is sliced directly from the original user string (preserving exact substring matching).

## 3. Strict Separation of "Unclear" vs. "Confirmed" on the 12 Fixed Decisions
- **Decision**: In the 12-item Decision List (`deliverable`, `platform`, `number of pages or screens`, `feature list`, `deadline`, `budget`, `who supplies content`, `design style`, `hosting and domain`, `users and roles`, `definition of done`, `number of revisions`), an item is marked `Confirmed` ONLY when a concrete, non-vague statement exists in the request. If the request only uses a vague term (e.g., `"ASAP"` for deadline or `"modern"` for design style), the vague phrase is flagged as `Unclear` in the findings list and the Decision List marks that decision `Missing` (referencing the vague quote in its note) so the draft brief field strictly reads `"To be confirmed"`.
- **Decision on Open-Ended Feature Lists**: If a client mentions a concrete feature plus an open-ended marker (e.g., `"a contact form, etc."` or `"and more"`), the named feature (`"contact form"`) is recorded as a Confirmed finding and added to the Deliverables Checklist, while the `featureList` decision and Draft Brief `Confirmed Features` field stay `Missing` / `"To be confirmed"` until the full feature list is confirmed.

## 4. Quote Validator & Highlighting Safety
- **Decision**: All user input is treated as untrusted plain text. Highlighting in the Original Wording panel renders React text nodes (`<span>` / `<mark>`) sliced by character offsets—never `dangerouslySetInnerHTML`.
- **Decision**: The grounding validator (`src/engine/validator.js`) checks `rawText.toLowerCase().includes(item.quote.toLowerCase())` for every `Confirmed` and `Unclear` item. It is shared across both the client rule engine and the Express backend (`server/aiService.js`) so no hallucinated AI quote can ever reach the frontend.

## 5. Guided Options & "Chosen by user" Isolation
- **Decision**: Detected project types cover all five requested categories: `website`, `online store`, `payment app with admin and KYC`, `mobile app`, and `dashboard`. Every option in the Guided Options panel is badged `"Suggested"` and is NEVER injected into the Draft Brief or Deliverables Checklist automatically. Ticked options appear strictly in a separate `"Chosen by user"` section with a live count of chosen pages/screens.

## 6. Additive Backend & Optional PostgreSQL Persistence
- **Decision**: Build a real Node/Express API in `/server` (`GET /api/health`, `POST /api/extract`, `POST /api/briefs`, `GET /api/briefs/:token`, `DELETE /api/briefs/:token`) and optional PostgreSQL persistence (`server/migrations/001_create_briefs.sql`), while keeping the entire core workflow functional in the browser when the backend and database are OFF.
- **Availability Gating**: On load, the frontend queries `GET /api/health` via `src/api/client.js` (`VITE_API_BASE_URL`). `"AI Assist"` and `"Save brief"` are enabled only when `/api/health` confirms the corresponding capability is available, and disabled with clear explanations otherwise.
- **Privacy & Data Retention**: Request logging masks tokens (`/api/briefs/:token`) and never logs request bodies, pasted text, or brief contents. Saving requires clicking `"Save brief"` and accepting a consent modal; the original pasted request is unchecked by default (`NULL` in DB unless explicitly ticked). Saved briefs use a 32-byte `crypto.randomBytes` `base64url` token, expire after 30 days (`expires_at`), and are purged by a periodic cleanup job (`cleanupExpiredBriefs`).
- **Resilience**: AI extraction uses a configurable timeout (`AI_TIMEOUT_MS`) with 1 retry on transient transport/timeout errors; if the server, AI key, or Postgres is unavailable, consistent `{ error, code }` JSON responses let the UI degrade cleanly back to local mode.

## 7. Known Dev-Only Audit Findings (Vitest 3)
- **Finding** (`npm audit`, 17 Dec 2026, after restoring the test suite): 3 vulnerabilities, all in the Vitest 3 dev-dependency tree — `tinypool <=2.1.1` (critical, 2 advisories counted) and `@vitest/mocker <=4.1.11` (moderate). `npm audit --omit=dev` reports 0.
- **Decision**: Keep Vitest 3 for now; do not run `npm audit fix --force` (it upgrades to Vitest 4, a breaking major).
- **Reason**: These packages run only on a developer machine while tests run; they are never installed in the production image (`Dockerfile` uses `npm ci --omit=dev`) or served to users. Upgrading the test runner mid-round risks breaking the 41 restored tests for no user-facing gain.
- **Follow-up**: Upgrade to Vitest 4 after the final round and re-run the full suite. This note will move to `TESTING.md` when that file is created.

## 8. Approximate Budgets Are Unclear (rule change, 17 Dec 2026)
- **Decision**: A budget softened by "around", "about", "roughly" or "approx." (e.g. "around 3k USD") is **Unclear**, not Confirmed. It is shown with its quote and the client is asked to confirm the figure, exactly like an approximate page count ("around 8-10 pages").
- **Why**: Consistency. Approximate counts were already Unclear, and the benchmark labelling rules (`benchmark/LABELLING.md`, general rule 2) treat every approximated value as hedged. Budgets were the one exception, kept only because an older regression test expected "Target budget around 3k USD." to be Confirmed.
- **Test change**: That test's expectation was changed from Confirmed to Unclear in its own commit. This is a deliberate rule change, **not a loosened test**: the test is stricter now (it also checks the Unclear item and its exact quote), and the exact-figure variants ("3k USD", "$3k", "₹50k") must still be Confirmed.

## 9. Client Reply Loop (Stage 2)
- **Same rules for replies**: the reply runs through the same extractor and context guard as the request. Every proposed update quotes the **reply** and is re-checked by the grounding validator against the reply text before it can be applied; failures are listed as "could not be verified" and can never be applied. Hedged, asked or vague answers stay **Unclear**.
- **Nothing changes until accepted**: proposals are shown as from → to with the reply quote; only accepted ones (and changes where the user chose the reply's value) create the next version.
- **Features answering an open question vs new scope**: if the feature list was still open, features in the reply answer that question (an update). If the feature list was already Confirmed, features not in the request are **New scope**, accepted individually. Constraints and responsibilities not in the request are always New scope.
- **Contradictions**: a different value for a Confirmed decision, a hedge on a Confirmed value, or "we no longer need X" for a confirmed feature is shown as **Changed** with both quotes; the user chooses "Keep original" or "Use reply". "Accept all verified" never decides a change.
- **Terse answers**: numbered answers are matched to the open question in that position ("2. July 1"), and "Label: answer" lines to that decision ("Budget: 5000 dollars"). These proposals say how they were matched, so the user can check them. Uninformative answers ("yes", "ok") are ignored.
- **Reply length**: replies over 25,000 characters are not matched (clear message). The request field only warns at that size; the reply is stricter to keep matching fast.
- **Versions** live in this browser only (IndexedDB, falling back to localStorage); the server stores nothing from the reply loop. Data read back from storage is re-verified (every reply quote against its stored reply); forged quotes are dropped. Version history is not part of the server "Save brief" link in this stage, so no schema change or migration was needed.
- **Defect fixed (Round 3 Stage 1 rule)**: the "<modifier> app" deliverable rule read "live in both app stores" as a deliverable "both app". Quantifiers (both, all, each, every, either, other, same) are now stop words and "app store(s)" is excluded. Found while writing sample replies; benchmark results are unchanged (results.json regenerated byte-identical).
