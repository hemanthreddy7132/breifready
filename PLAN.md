# BriefReady — Implementation Plan

> Historical: the original Round 1 plan, kept unchanged for reference. Some files it names (`api/extract.js`, `server/ai-dev-proxy.mjs`, `npm run dev:ai`) were replaced by the Express API in `server/`; see [ARCHITECTURE.md](ARCHITECTURE.md) for what exists now.

## 1. File Structure

```text
briefready/ (workspace root)
├── api/
│   └── extract.js              # Tiny serverless function (Vercel/Netlify/Node compatible) for optional AI extraction
├── server/
│   └── ai-dev-proxy.mjs        # Local optional dev proxy server so `npm run dev:ai` works locally without exposing API keys
├── src/
│   ├── data/                   # Separate editable rule data files
│   │   ├── vagueWords.js       # Vague/ambiguous phrases and why they need clarification
│   │   ├── decisionList.js     # Fixed 12-item decision checklist definitions & patterns
│   │   ├── optionMenus.js      # Curated guided options per detected project type
│   │   └── sampleRequests.js   # Built-in demo & test-bench requests
│   ├── engine/
│   │   ├── extractor.js        # Deterministic rule-based extractor (Confirmed / Unclear / Missing)
│   │   ├── validator.js        # Case-insensitive exact-substring grounding validator
│   │   ├── projectDetector.js  # Detects project type (website, online store, payment app with admin and KYC, mobile app, dashboard)
│   │   ├── briefBuilder.js     # Builds editable brief, checklist, and prioritized client questions from CONFIRMED items only
│   │   ├── aiExtractor.js      # Client-side opt-in AI call (strict JSON validation + grounding pass + graceful fallback)
│   │   └── sanitize.js         # Untrusted text escaping & safe highlight span builder (no raw HTML injection)
│   ├── components/
│   │   ├── Header.jsx          # Brand, theme toggle (light/dark), validator badge, sample loader
│   │   ├── RequestInput.jsx    # Paste textarea, clear/sample actions, char limit warning, AI opt-in control + consent modal
│   │   ├── HighlightedSource.jsx # Original wording view with clickable/accessible quoted phrase highlights
│   │   ├── ExtractionReview.jsx  # Confirmed / Unclear / Missing item cards + 12-item fixed Decision List
│   │   ├── GuidedOptions.jsx   # Project-type curated option menus + "Chosen by user" section + page/screen counter
│   │   ├── BriefOutputs.jsx    # Editable Draft Brief, Editable Deliverables Checklist, Prioritized Questions + 1-click Copy
│   │   └── Toast.jsx           # Accessible status feedback for copy/actions
│   ├── App.jsx                 # Main SPA layout and state orchestration
│   ├── main.jsx                # React mount
│   └── index.css               # Tailwind CSS v4 entry + theme tokens
├── tests/
│   ├── fixtures.js             # 14 sample requests with expected Confirmed/Unclear/Missing assertions
│   ├── extractor.test.js       # Automated tests for extraction, decision list, brief generation, edge cases
│   └── validator.test.js       # Automated tests for grounding validator & AI proposal sanitization
├── index.html
├── package.json
├── vite.config.js
├── PLAN.md
├── DECISIONS.md
├── README.md
└── SUBMISSION.md
```

## 2. Core Data Model

Every extracted finding uses the unified item model:

```js
{
  id: string,          // Stable unique identifier
  label: "Confirmed" | "Unclear" | "Missing",
  title: string,       // Short human-readable point or decision name
  quote: string,       // Exact substring from pasted request (required for Confirmed/Unclear; "" for Missing)
  note: string,        // Why it was flagged or context from the request
  question: string,    // Actionable question to ask the client if unresolved
  priority: "blocking" | "high" | "medium" | "low",
  category?: string,   // e.g., "deliverable", "platform", "feature", "constraint", "date", "responsibility", "decision"
  decisionKey?: string,// Links to one of the 12 fixed decision items when applicable
  source?: "rules" | "ai",
  verified?: boolean   // Set by grounding validator
}
```

## 3. Build Order

1. **Step 1 — Planning & Git**: Write `PLAN.md`, `DECISIONS.md`, initialize Git repository.
2. **Step 2 — App Scaffold**: Set up `package.json`, React, Vite, Tailwind CSS, and Vitest with minimal dependencies.
3. **Step 3 — Rule Data & Core Engine**:
   - Separate rule files (`vagueWords.js`, `decisionList.js`, `optionMenus.js`).
   - Deterministic `extractor.js` extracting deliverables, features, constraints, dates, responsibilities, vague terms, and evaluating the 12 fixed decisions.
   - `validator.js` verifying every `Confirmed` and `Unclear` quote is an exact case-insensitive substring of the pasted text; failing items move to `Missing` and counts update (`N of N quotes verified`).
   - `briefBuilder.js` generating editable brief fields (`"To be confirmed"` for anything unresolved), deliverables checklist (Confirmed items only), and prioritized questions (blocking first).
4. **Step 4 — UI & Three Improvements**:
   - Core two-column/responsive workspace: paste box + highlighted original wording, extraction review + 12-decision checklist, editable outputs + one-click copy.
   - Improvement 1: Grounding Validator badge (`"N of N quotes verified"`) + detailed verification breakdown + strict downgrade on unverified quotes.
   - Improvement 2: Guided Options panel by detected project type (`website`, `online store`, `payment app with admin and KYC`, `mobile app`, `dashboard`) with `"Suggested"` badges, separate `"Chosen by user"` section, and live chosen page/screen counter.
   - Improvement 3: Optional AI Extraction Layer (OFF by default, explicit user consent modal before any text leaves the browser, tiny server-side proxy `api/extract.js` + local dev endpoint so API keys never reach the browser, strict JSON schema + grounding validator pass, full fallback when off/slow/failing).
5. **Step 5 — Sample Suite, Edge Cases & Verification**:
   - Write 14 sample requests + automated tests (`vitest`) covering all core rules, 12 decisions, validator downgrades, empty input, very long input, HTML/XSS injection attempts, dates & responsibilities, and a complete request that settles everything.
   - Run automated tests, run production build (`npm run build`), verify running app in headless/browser check if available.
6. **Step 6 — Documentation & Final Review**:
   - Complete `README.md`, `SUBMISSION.md`, update `DECISIONS.md`, commit cleanly, and deliver honest self-review.
