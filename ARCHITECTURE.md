# BriefReady architecture

BriefReady is a React single-page app with its own rule engine in the browser, plus an optional Express API that serves the built app and adds saving, client questionnaires and AI extraction. Everything that matters works without the API.

## Components

```mermaid
flowchart LR
  subgraph Browser
    UI["React UI<br/>src/App.jsx, src/components, src/pages"]
    ENG["Rule engine<br/>src/engine: extractor, contextGuard,<br/>validator, briefBuilder, replyMatcher, versions"]
    STORE[("Browser storage<br/>IndexedDB 'briefready'<br/>localStorage fallback")]
    UI --> ENG
    UI <--> STORE
  end
  subgraph Server["Express API (server/), one Render service"]
    API["app.js: /api/health, /api/extract, /api/briefs<br/>questionnaires.js: /api/questionnaires, /api/q, /api/owner<br/>also serves dist/"]
    AISVC["aiService.js<br/>provider chain (AI_PROVIDERS), timeouts,<br/>retry, daily cap, shared validator"]
    API --> AISVC
  end
  PG[("PostgreSQL (Neon)<br/>briefs, questionnaires,<br/>questionnaire_answers")]
  GEM["Google Gemini API"]
  GROQ["Groq API (fallback)"]
  UI -- "fetch /api (optional)" --> API
  API --> PG
  AISVC --> GEM
  AISVC -. "if Gemini fails" .-> GROQ
  AISVC -. "imports src/engine/validator.js" .-> ENG
```

- **Rule engine (browser).** `extractor.js` finds deliverables, features, constraints, dates and the 12 fixed decisions with English patterns from `src/data/`. `contextGuard.js` rejects matches that are hedged, negated or asked. `validator.js` keeps an item only if its quote is an exact, case-insensitive substring of the source text. `briefBuilder.js` builds the draft brief, checklist and one question per open decision. `replyMatcher.js` and `versions.js` run the reply loop. `exportBrief.js` builds the downloads.
- **React UI.** `App.jsx` holds state and the 8 steps; `main.jsx` routes `/q/:token` (client form) and `/owner/:token` (owner view) and wraps every page in `ErrorBoundary`. `api/wake.js` retries while a sleeping server wakes; `api/aiMessages.js` turns AI failures into one-line messages. `public/theme.js` applies the system theme before the first paint.
- **Express API.** One process serves `dist/` and `/api/*` (`server/index.js`). At start-up it applies `server/migrations/*.sql` in order, then deletes expired rows at boot and every hour.
- **PostgreSQL.** Optional. Without `DATABASE_URL` the save and questionnaire routes answer 503 and the UI disables those buttons with the reason.
- **AI providers.** Optional, server-side only, off until the user consents in the UI. `AI_PROVIDERS` lists them in order (Google Gemini, then Groq); a provider without a key is skipped. Every provider's answer goes through the same strict JSON parsing and the same quote validator.

## Data model

### Server (PostgreSQL)

```mermaid
erDiagram
  briefs {
    bigserial id PK
    bytea token_hash "UNIQUE, SHA-256 of the 32-byte token"
    text token "legacy, NULL for new rows (migration 003)"
    jsonb brief_json
    jsonb checklist_json
    jsonb questions_json
    text original_request "NULL unless the user ticks the box"
    timestamptz created_at
    timestamptz expires_at "created_at + BRIEF_TTL_DAYS (30)"
  }
  questionnaires {
    bigserial id PK
    bytea client_token_hash "UNIQUE, SHA-256, 32 bytes"
    bytea owner_token_hash "UNIQUE, SHA-256, 32 bytes"
    text title "1-120 chars"
    text note "NULL or up to 1000 chars"
    jsonb questions_json
    timestamptz created_at
    timestamptz expires_at "1, 3, 7 or 14 days"
    timestamptz answered_at
    timestamptz revoked_at
    integer reopened_count
  }
  questionnaire_answers {
    bigserial id PK
    bigint questionnaire_id FK "ON DELETE CASCADE"
    jsonb answers_json
    timestamptz submitted_at
  }
  questionnaires ||--o{ questionnaire_answers : has
```

- Migrations: `001_create_briefs.sql`, `002_create_questionnaires.sql`, `003_hash_brief_tokens.sql`. All are safe to run again. 003 adds `token_hash`, backfills it, and fills it by trigger for any row still written with a plain token, so the code deployed before it keeps working.
- Cleanup: `DELETE FROM briefs WHERE expires_at <= NOW()`; questionnaires are deleted (answers cascade) once `expires_at` is more than `QN_RETENTION_DAYS` (7) in the past.
- Questionnaire status, in priority order: revoked > expired > answered > waiting.

### Browser

| Key | Where | Contents | Removed by |
|---|---|---|---|
| `briefready.replyLoop.v1` | IndexedDB database `briefready` (localStorage if IndexedDB fails) | The request text, every version (items, decisions, reply text, label, time) and the reply draft | "Delete all local data", or "Start a new history" after editing the request |
| `briefready.replyLoop.v1.flush` | localStorage | A reply-loop save still pending when the page was hidden or closed, written synchronously; read before the regular copy on the next load | The next successful save, or "Delete all local data" |
| `briefready.questionnaireImport.v1` | localStorage | Answers handed from the owner view to step 7 | Read once by the app, then deleted |
| `briefready.requestDraft.v1` | sessionStorage (this tab only) | The request typed in step 1, so a refresh does not lose it; not written on `?brief=` pages | Clearing the box, "Delete all local data", "Start fresh" on the error screen, or closing the tab |
| `briefready.qnDraft.v1:<client token>` | sessionStorage, on the client's own device | The client's unsent answers and skipped questions | Sending the answers, the link being closed or gone, "Start fresh", or closing the tab |

Data read back from storage is re-verified: every reply quote is checked again against the reply it came from, and anything that fails is dropped.

## Sequences

### Reply loop (steps 7–8, all in the browser)

```mermaid
sequenceDiagram
  actor U as User
  participant UI as React UI
  participant M as replyMatcher
  participant V as validator
  participant S as Browser storage
  U->>UI: Paste the client's reply (step 7)
  UI->>S: Create version 1 from the current outputs (first use only)
  UI->>M: matchReply(version, reply, open questions)
  M->>M: Run the extractor and context guard on the reply
  M->>V: Check every quote against the reply text
  V-->>M: Verified or "could not be verified"
  M-->>UI: Proposals (from -> to, reply quote), Changed, New scope
  U->>UI: Accept items, choose Keep original / Use reply
  U->>UI: Apply N accepted -> create version N+1
  UI->>S: Save the chain (guarded against double clicks and repeated replies)
  UI-->>U: Steps 4-6 regenerated, history in step 8
```

### Client questionnaire round trip

```mermaid
sequenceDiagram
  actor O as Owner
  actor C as Client
  participant UI as App (owner's browser)
  participant API as Express API
  participant DB as PostgreSQL
  O->>UI: Create client questionnaire (step 6)
  UI->>API: POST /api/questionnaires (title, note, questions, expiry)
  API->>DB: Insert SHA-256 hashes of two new 32-byte tokens
  API-->>UI: Client link /q/token and owner link /owner/token (shown once)
  O-->>C: Sends the client link
  C->>API: GET /api/q/token (noindex, no-store)
  API-->>C: Title, note and question texts only
  C->>API: POST /api/q/token/answers (honeypot, size and rate limits)
  API->>DB: Store answers and mark answered, in one statement
  O->>API: GET /api/owner/token
  API-->>O: Status and latest answers
  O->>UI: Import answers into the reply loop
  UI->>UI: Step 7 with the answers; quotes must lie inside the client's answers
```

### AI extraction

```mermaid
sequenceDiagram
  actor U as User
  participant UI as React UI
  participant API as /api/extract
  participant AI as aiService
  participant G as Gemini
  participant Q as Groq
  UI->>API: GET /api/health (each provider probed at most once per 10 min)
  U->>UI: Turn on AI Assist, accept consent, Run AI Assist
  UI->>API: POST /api/extract {text}
  API->>AI: Per-IP limit, daily cap (every provider call counts)
  AI->>G: Primary model (timeout 8 s, Gemini gets at most 9 s)
  alt busy (503/429)
    AI->>G: Retry after 400 ms, then the fallback model
  end
  alt Gemini failed: 503, 429, timeout, network, non-JSON or any other error
    AI->>Q: Same prompt (rest of the 19 s budget)
    Q-->>AI: JSON proposals
  else
    G-->>AI: JSON proposals
  end
  AI->>AI: Drop malformed items, shared quote validator
  AI-->>UI: Verified proposals, rejected count, which provider answered (or error with a kind)
  UI->>UI: Validate again against the request and merge
  Note over UI: On any failure: one-line message,<br/>rule-based review unchanged
```

## Security design

- **Quote validator.** One function (`src/engine/validator.js`) is used by the rule engine, the reply matcher, the client-side AI merge and the server's AI service. Nothing is shown as Confirmed or Unclear unless its quote is an exact substring of the text it claims to come from. For imported questionnaire answers the matcher also masks everything outside the client's answers, so a quote cannot borrow the question labels.
- **Hashed tokens.** Saved-brief, client and owner tokens are 32 random bytes (base64url, 43 characters), never stored by the current code: the database holds their SHA-256 hashes, and a lookup re-checks the hash with `crypto.timingSafeEqual`. An owner token does not work as a client token and vice versa; every questionnaire miss is the same 404. Saved briefs created before migration 003 keep their old plain token column until they expire (at most 30 days); nothing reads it.
- **Rate limits.** All API calls: 120 per minute per IP. AI extraction: 10 requests per minute per IP, and 200 AI provider calls per day across all providers (a request that falls back to Groq counts two). Questionnaires: 20 created per hour per IP (300 in total), 10 submissions per 15 minutes per IP (300 in total).
- **No indexing.** `/q/` and `/owner/` pages and their API routes send `X-Robots-Tag: noindex, nofollow, noarchive`, `Cache-Control: no-store` and `Referrer-Policy: no-referrer`; `robots.txt` disallows `/q/`, `/owner/` and `/api/`.
- **No logging of text.** Request logs hold an id, method, path with any token replaced by `:token`, status and duration. Request text, replies, answers and AI output are never logged; AI logs hold only provider, model, upstream status and error type.
- **Input handling.** JSON body limits (100 kb, answers 512 kb), length limits on every field, control characters removed from answers, a hidden honeypot field, and an answer submission that is one atomic SQL statement (two simultaneous submits store one).
- **Headers.** `helmet` defaults (a Content-Security-Policy that blocks inline scripts, `nosniff`, frame protection) and a CORS allowlist.
- **Secrets.** Keys are read from environment variables on the server only; `.env` is git-ignored and Docker-ignored; tests use `TEST_DATABASE_URL` and refuse to run if it equals `DATABASE_URL`.

## Failure and fallback behaviour

| Situation | What the user sees |
|---|---|
| No API at all (static hosting, offline) | "Backend: Offline (Local mode)". Steps 1–8 and export work; save, questionnaires and AI are disabled with a reason |
| Server asleep (free hosting) | "Waking up the server, the core review already works"; health is retried with back-off for about two minutes, then "The server is not answering" with **Try again**. Client and owner pages wait the same way |
| Database down or not configured | Save and questionnaire buttons disabled with the reason; client links show "We could not reach the server" with **Try again** |
| Questionnaire tables missing | 503 "not set up on this server yet" |
| First AI provider busy, rate-limited, timed out, unreachable or unreadable | The next provider in `AI_PROVIDERS` is tried (Gemini → Groq) within the 19 s budget; the result names who answered |
| AI busy, rate-limited, over quota, timed out, malformed or unreachable (every provider) | One line naming the cause and "Your rule-based review is unchanged."; the review is not touched |
| Expired, revoked or answered questionnaire | A clear page for each state (410 / 409); the owner can still read expired answers for 7 days |
| A rendering error | "Something went wrong on this page" with **Reload**, and "Start fresh" after a confirmation; no white screen |
| Browser storage unavailable or full | A message in step 7; the review still works |

## Design trade-offs

- **Rules first, AI optional.** A deterministic extractor is explainable, free, offline and testable, at the cost of recall on unusual phrasing (held-out recall 77%). AI can add items but never bypass the validator.
- **Exact-substring grounding.** Strict and simple; it rejects paraphrases even when they are correct, which is the intended bias (no invented facts).
- **Local version history.** Keeps client replies off the server and needs no schema, but history does not follow the user between devices.
- **Short questionnaire lifetime.** 1–14 days plus 7 days of owner access keeps little client data on the server; owners must import in time.
- **One service.** Serving the app and API from one origin avoids CORS and keeps deployment to one Render service, but the app shares the API's cold start (mitigated by the local-first design).
- **Migrating saved-brief tokens in place.** Migration 003 hashes them without breaking links: it keeps the old column readable and adds a trigger so the old code can run alongside during the deploy. The cost is a legacy column and a trigger that can be dropped once no pre-003 row remains (30 days after the deploy).
