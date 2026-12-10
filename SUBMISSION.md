# BriefReady — Hackathon Round 2 Submission

## Completed Features
- **Zero-Login Single-Page Workflow**: Paste one client email or chat message (or load any of 4 built-in samples in one click) and immediately review the breakdown with no accounts, no database, and no local storage of pasted text.
- **Side-by-Side Highlighted Original Wording**: Displays the client's original text next to the extracted review with interactive, XSS-safe highlights for `Confirmed` (green) and `Unclear` (amber) verbatim quotes.
- **Strict Grounding & Labelling**: Extracts explicit deliverables, features, constraints, dates, and responsibilities as `Confirmed`; flags subjective or unbounded terms (`modern`, `simple`, `clean`, `ASAP`, `quickly`, `fast`, `professional`, `user-friendly`, `a few pages`, `etc.`, `like Uber`, `affordable`, etc.) as `Unclear`; marks missing items as `Missing`.
- **Fixed 12-Decision Checklist**: Evaluates `Deliverable`, `Platform`, `Number of pages or screens`, `Feature list`, `Deadline`, `Budget`, `Who supplies content (text, images, logo)`, `Design style`, `Hosting and domain`, `Users and roles`, `Definition of done`, and `Number of revisions` strictly as `Confirmed` or `Missing`.
- **Editable Outputs & One-Click Copy**:
  - Editable **Draft Brief** populated strictly from Confirmed facts (all unresolved fields read `"To be confirmed"`).
  - Editable **Deliverables Checklist** generated from Confirmed scope only, with add/remove/check-off support.
  - Editable **Prioritized Client Questions** sorted `blocking` → `high` → `medium` → `low`.
  - One-click Copy buttons with accessible toast feedback for Brief, Checklist, Questions, and Chosen Options.
- **Accessibility & Theming**: Responsive layout, keyboard focus indicators, semantic landmarks/ARIA labels, light and dark mode toggle, clear empty and error states.
- **Automated Test Suite**: 14 sample fixtures (covering empty input, >30k-char long input, HTML/XSS tag injection, dates & responsibilities, open-ended markers, and a full 12/12 settled spec) plus unit tests for the grounding validator and optional AI fallback (`20/20` Vitest checks passing).

## Technology and Implementation Details
- **Stack**: React 19, Vite 6, Tailwind CSS v4, Vitest 3 (minimal dependencies; no runtime UI kits, no backend DB, no external NLP packages).
- **Separate Editable Rule Data**:
  - `src/data/vagueWords.js`: Vague phrase patterns, ambiguity explanations, clarifying questions, and priority.
  - `src/data/decisionList.js`: Fixed 12-decision schema and missing-decision prompts.
  - `src/data/optionMenus.js`: Curated option menus for the 5 project types.
  - `src/data/sampleRequests.js`: One-click demo requests.
- **Core Engine (`src/engine/`)**:
  - `extractor.js`: Sentence/clause splitter (preserving dots in `Next.js`, `WCAG 2.1`, and domains) and deterministic quote-slicing extractors.
  - `validator.js`: Case-insensitive exact-substring verifier with original-casing recovery and automatic `Missing` downgrade on unverified quotes.
  - `projectDetector.js`: Keyword-based detector across the 5 project types.
  - `briefBuilder.js`: Brief, checklist, and prioritized question generator + plain-text copy formatters.
  - `sanitize.js`: HTML entity escaping and safe React text-segment highlighter (no `dangerouslySetInnerHTML`).
  - `aiExtractor.js`: Strict JSON schema parser, timeout-guarded fetch client, and validator-gated merger.
- **Server-Side AI Proxy (`api/extract.js`, `server/ai-dev-proxy.mjs`)**: Supports `GEMINI_API_KEY` or `OPENAI_API_KEY` exclusively on the server; returns structured HTTP 503/502/400 JSON errors when unconfigured or failing.

## Changes from the Original Plan (`PLAN.md`)
1. Added `src/components/AiConsentModal.jsx` as a dedicated accessible dialog component (rather than inlining the modal inside `RequestInput.jsx`) to keep consent UX clean and keyboard-trapped/readable.
2. Added `src/data/sampleRequests.js` and 1-click sample buttons in `RequestInput.jsx` so judges can test all key project types without manual typing.
3. Refined `splitIntoClauses` in `src/engine/extractor.js` after test failures showed naive `.` splitting broke `Next.js`, `WCAG 2.1`, and `etc.`; also tightened `confirmed-${d.key}` lookup when syncing post-validation decision statuses so `Unclear` items sharing a `decisionKey` never overwrite a valid `Confirmed` decision.

## The Three Improvements for Round 3
1. **Quote Grounding Validator with Visible Verification Count**:
   - Every `Confirmed` and `Unclear` item must match an exact case-insensitive substring of the pasted text (`src/engine/validator.js`).
   - Failing items are automatically downgraded to `Missing`, stripped of their unverified quote, and flagged with an explanation.
   - Header and Review panel prominently display `"N of N quotes verified"` (plus rejected-quote counts if any claim failed).
2. **Guided Options by Detected Project Type + Page/Screen Counter**:
   - Automatically detects `Website`, `Online store`, `Payment app with admin and KYC`, `Mobile app`, or `Dashboard` (with manual switcher).
   - Displays curated option groups labeled **Suggested** for open decisions—never auto-added to the Draft Brief.
   - Ticked options appear strictly in a separate **Chosen by user** panel with a live count of chosen pages/screens and a one-click copy button.
3. **Optional AI Extraction Layer (OFF by Default)**:
   - Disabled by default (`AI Assist: OFF`); asks explicit user consent via modal before any pasted text leaves the browser.
   - Calls a tiny server-side proxy (`api/extract.js` / `server/ai-dev-proxy.mjs`) so API keys never enter client code.
   - Enforces strict `{ proposals: [...] }` JSON format with verbatim quotes, passes every AI proposal through the same `validateItems()` grounding validator, and falls back gracefully if off, unconfigured, slow (>10s), or failing.
