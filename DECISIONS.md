# BriefReady — Engineering & Product Decisions

This document logs autonomous decisions made during the build so judges and maintainers can see the reasoning behind every trade-off.

## 1. Language & Dependency Minimalism
- **Decision**: Use plain modern JavaScript (ESM + React 19 + Vite + Tailwind CSS v4 + Vitest) with zero runtime UI component libraries, zero backend frameworks, and zero external NLP libraries.
- **Reason**: Keeps dependencies minimal, licensing crystal-clear (MIT), static build fast and small, and eliminates supply-chain or bundle bloat while keeping all logic inspectable.

## 2. Deterministic Rule Engine vs. Unbounded Regex
- **Decision**: Split pasted client requests into clauses/sentences cleanly and apply structured pattern matchers loaded from separate data files (`src/data/vagueWords.js`, `src/data/decisionList.js`, `src/data/optionMenus.js`).
- **Reason**: Satisfies the requirement to keep rule data in separate editable files, guarantees deterministic offline execution in the browser with zero secrets, and ensures every extracted `Confirmed` and `Unclear` quote is sliced directly from the original user string (preserving exact substring matching).

## 3. Strict Separation of "Unclear" vs. "Confirmed" on the 12 Fixed Decisions
- **Decision**: In the 12-item Decision List (`deliverable`, `platform`, `number of pages or screens`, `feature list`, `deadline`, `budget`, `who supplies content`, `design style`, `hosting and domain`, `users and roles`, `definition of done`, `number of revisions`), an item is marked `Confirmed` ONLY when a concrete, non-vague statement exists in the request. If the request only uses a vague term (e.g., `"ASAP"` for deadline or `"modern"` for design style), the vague phrase is flagged as `Unclear` in the findings list and the Decision List marks that decision `Missing` (referencing the vague quote in its note) so the draft brief field strictly reads `"To be confirmed"`.
- **Reason**: Directly enforces the core rule: *"Check a fixed decision list and mark each Confirmed or Missing"* and *"Every unresolved field reads 'To be confirmed'"*.

## 4. Quote Validator & Highlighting Safety
- **Decision**: All user input is treated as untrusted plain text. Highlighting in the Original Wording panel renders React text nodes (`<span>` / `<mark>`) sliced by character offsets—never `dangerouslySetInnerHTML`.
- **Reason**: Guarantees zero HTML/script injection even when a client request contains `<script>`, `<img>`, or malformed HTML tags.
- **Decision**: The grounding validator checks `rawText.toLowerCase().includes(item.quote.toLowerCase())` for every `Confirmed` and `Unclear` item (excluding empty quotes). If any item fails validation, it is moved to `Missing` with a note explaining the failed quote verification, and the header badge displays `"N of N quotes verified"` (where `N` is verified over total proposed quotes, and after downgrade all active Confirmed/Unclear quotes are verified). We track both `verifiedCount` and `totalAttemptedQuotes` (including any rejected AI/rule quotes) so the judge can clearly see if any quote was caught and downgraded!

## 5. Guided Options & "Chosen by user" Isolation
- **Decision**: Detected project types cover all five requested categories: `website`, `online store`, `payment app with admin and KYC`, `mobile app`, and `dashboard` (with `website` as fallback when ambiguous, clearly labeled). Every option in the Guided Options panel is badged `"Suggested"` and is NEVER injected into the Draft Brief or Deliverables Checklist automatically. Ticked options appear strictly in a separate `"Chosen by user"` section, which includes a live count of chosen pages/screens (plus option to include a separate copyable "Chosen Options Summary" if desired, kept clearly distinct from client-confirmed facts).

## 6. Optional AI Extraction Layer Architecture
- **Decision**: Provide `api/extract.js` (standard Node/Web Request handler compatible with Vercel/Netlify serverless functions) AND a zero-dependency local Node HTTP dev server (`server/ai-dev-proxy.mjs`) reading `OPENAI_API_KEY` or `GEMINI_API_KEY` from environment variables only—never exposed to `VITE_*` client env vars.
- **Decision**: In the browser, the AI toggle is **OFF by default**. Enabling it or clicking "Run AI Assist" opens an explicit consent prompt warning the user that pasted text will be sent to the configured server-side endpoint (`/api/extract`). Every AI-returned item must match `{label, title, quote, note, question, priority}` and passes through the exact same `validateItems()` grounding validator before entering state. If the endpoint is missing, slow (10s timeout), returns invalid JSON, or errors, the app displays a non-blocking notice and continues working seamlessly with the local rule engine.

## 7. Persistence Policy
- **Decision**: Zero `localStorage`/`sessionStorage` for pasted text, no database, no accounts. Theme preference (light/dark) uses React state + `prefers-color-scheme` (or optional UI toggle in memory) so nothing about user text is ever persisted.
