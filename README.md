# BriefReady

**BriefReady** turns a messy client message (email, WhatsApp, Slack, or DM) into a verified, editable draft project brief—separating **Confirmed** facts from **Unclear** vague phrases and **Missing** decisions without ever inventing a requirement.

## Why BriefReady?
Client requests like *"Build a modern, clean website quickly with a few pages and a contact form, etc. Need this ASAP"* leave out page counts, concrete features, budget, deadline, content ownership, and definition of done. Builders end up guessing, leading to scope creep and mismatched expectations. BriefReady solves this in the browser with zero sign-in and zero stored data.

## Features
- **Side-by-Side Source Review**: Paste a request and view the original wording alongside the breakdown with verified **Confirmed** (green) and **Unclear** (amber) highlights.
- **Exact Substring Grounding Validator**: Every Confirmed and Unclear item must match an exact case-insensitive substring of the pasted text. Unverified claims are automatically moved to **Missing**, and the UI shows `N of N quotes verified`.
- **Vague Term Detection**: Flags subjective or unbounded phrases (`modern`, `simple`, `clean`, `ASAP`, `quickly`, `fast`, `professional`, `user-friendly`, `a few pages`, `etc.`, `like Uber`, etc.) as **Unclear** with targeted client questions.
- **Fixed 12-Decision Check**: Strictly marks each core project decision as **Confirmed** or **Missing** (`Deliverable`, `Platform`, `Number of pages or screens`, `Feature list`, `Deadline`, `Budget`, `Who supplies content`, `Design style`, `Hosting and domain`, `Users and roles`, `Definition of done`, `Number of revisions`).
- **Editable Outputs & One-Click Copy**:
  - Editable **Draft Brief** (unresolved fields default to `"To be confirmed"`)
  - Editable **Deliverables Checklist** (built from Confirmed details only)
  - Editable **Prioritized Client Questions** (blocking questions first)
- **Guided Options by Project Type**: Curated option menus for `Website`, `Online store`, `Payment app with admin and KYC`, `Mobile app`, and `Dashboard`. All options are labeled **Suggested** and never auto-added to the brief—ticked items go strictly into a separate **Chosen by user** section with a live count of chosen pages/screens.
- **Optional AI Extraction Layer (OFF by Default)**: Asks explicit user consent before sending text to a tiny server-side proxy (`/api/extract`) so API keys never reach the browser. AI proposals must return strict JSON with verbatim quotes and pass through the exact same grounding validator. The app works 100% locally when AI is off, slow, or unavailable.
- **Privacy & Security**: No database, no accounts, no storage of pasted text. All pasted input is treated as untrusted text and escaped/rendered safely without HTML injection.

## How to Run Locally

### Prerequisites
- Node.js 20+ and npm

### Install & Run (100% Local Mode)
```bash
npm install
npm run dev
```
Open the URL printed by Vite (typically `http://localhost:5173`).

### Run Tests & Production Build
```bash
npm test
npm run build
npm run preview
```

### Optional AI Proxy (Server-Side Key Only)
If you want to test the optional AI Assist layer locally:
1. Set `GEMINI_API_KEY` or `OPENAI_API_KEY` in your shell environment (never prefix with `VITE_`).
2. Start the tiny local proxy in one terminal:
   ```bash
   npm run dev:ai
   ```
3. Start Vite in another terminal:
   ```bash
   npm run dev
   ```
4. In the app header, click **AI Assist: OFF**, review and accept the consent prompt, and click **Run AI Assist**.

## Editable Rule Data Files
All deterministic rules live in separate editable data modules under `src/data/`:
- `src/data/vagueWords.js` — Vague phrases, why they are ambiguous, and clarifying questions
- `src/data/decisionList.js` — Fixed 12-decision checklist definitions
- `src/data/optionMenus.js` — Curated project-type menus (`website`, `online-store`, `payment-kyc`, `mobile-app`, `dashboard`)
- `src/data/sampleRequests.js` — Built-in sample requests for quick testing

## How It Works
1. **Normalize & Extract (`src/engine/extractor.js`)**: Scans the pasted request against `VAGUE_TERMS` and concrete decision matchers, slicing verbatim substrings directly from the input.
2. **Validate (`src/engine/validator.js`)**: Verifies every `Confirmed` and `Unclear` item's `quote` is a non-empty case-insensitive substring of the input. Any failing item is moved to `Missing`.
3. **Detect Project Type (`src/engine/projectDetector.js`)**: Matches explicit keywords to suggest the relevant Guided Options menu.
4. **Build Outputs (`src/engine/briefBuilder.js`)**: Populates the Draft Brief from Confirmed facts only (`"To be confirmed"` otherwise), creates the Deliverables Checklist from Confirmed items, and sorts Client Questions (`blocking` → `high` → `medium` → `low`).

## Limitations
- **Rule-based English extraction**: The offline deterministic engine uses structured English patterns and keyword rules (`src/data/`). Unusual phrasing, non-English requests, or highly implicit context may be left as `Missing` rather than guessed—by design, so no unverified requirement enters the brief.
- **No persistence**: Reloading the page clears the pasted text and edits because nothing is stored in a database or `localStorage`.
- **AI Assist requires server config**: In static-only hosting without a `/api/extract` serverless function and API key, AI Assist gracefully reports unavailable and falls back to the local engine.

## Disclosure of AI Tools Used
- **Antigravity AI coding assistant**: Used during Hackathon Round 2 to plan the architecture, generate React/Vite/Tailwind source code, rule data modules, automated Vitest fixtures, and documentation, with all logic verified by running `npm test` and `npm run build`.
- **Optional Runtime AI Layer**: Supports user-opted-in Gemini or OpenAI calls via `api/extract.js`, disabled by default and gated behind explicit user consent and the local quote grounding validator.
