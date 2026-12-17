# BriefReady roadmap

Each item says why it matters and what it depends on. Nothing here is built yet.

## Near term

### Drop the legacy plain-token column
- **Why.** Migration 003 hashes saved-brief tokens but keeps `briefs.token` and a trigger so the old code could run during the deploy. Rows saved before 003 keep their plain token until they expire.
- **Depends on.** 30 days after migration 003 is live (every pre-003 row expired), a migration 004 that drops the trigger and the `token` column.

### Version history saved via the private link
- **Why.** Versions now live in one browser; a freelancer who switches laptop, or wants to share the history with a colleague, loses it. Importing questionnaire answers also needs that same browser.
- **Depends on.** A migration adding the version chain (request, versions, reply texts) to `briefs`, or a separate table; the same 30-day expiry and delete; re-verification of every stored quote on load, as the browser store already does; a clear consent line, because replies would then be stored on the server.

### Wider phrasing coverage in English
- **Why.** Held-out recall is 77%; users & roles (F1 40%) and content supply (F1 57%) are the weakest decisions (see [benchmark/REPORT.md](benchmark/REPORT.md)).
- **Depends on.** New labelled examples first (the held-out split must not be used for tuning), then rules for named user groups, "we will send the copy" style responsibilities and platform words such as "web portal".

### More AI providers or a paid tier
- **Why.** Gemini's free tier timed out on production during the Stage 7 deploy; Groq answered. Both are free tiers whose terms allow keeping submitted text.
- **Depends on.** A budget for a paid tier with no-training terms, or another provider added to `AI_PROVIDERS` (one adapter in `server/aiService.js`, same validator and tests).

## Long term

### A larger, independent benchmark
- **Why.** The 62 requests and their labels were written by the AI coding agent, so the scores may be optimistic and share the agent's blind spots.
- **Depends on.** Real (anonymised, with permission) or independently written requests, labelled by at least two people other than the agent using [benchmark/LABELLING.md](benchmark/LABELLING.md), with agreement measured; a new held-out split never seen during tuning.

### Other languages
- **Why.** Many clients write in mixed or non-English text; the rules and vague-word lists are English only.
- **Depends on.** The independent benchmark above (per language), per-language rule data in `src/data/`, and language detection so the wrong rules are never applied.

### Team workspaces with accounts and role-based access
- **Why.** Agencies want shared briefs, history and questionnaires, with owners, editors and read-only reviewers.
- **Depends on.** Authentication, an organisations/members/roles schema, moving version history to the server (above), per-record authorisation on every route, audit logging, and a privacy review of what is stored and for how long. This is the largest change and would end the "no account" model for those users, so it should stay optional.

### Email and chat integrations
- **Why.** Requests and replies arrive by email, Slack or WhatsApp; copying them in by hand is the main friction.
- **Depends on.** Accounts (to know whose inbox), OAuth with each provider, storing as little message content as possible, and the same validator on everything imported.

### PDF and DOCX export
- **Why.** Clients often expect a formatted document to sign off.
- **Depends on.** A document library or a server-side renderer (a new dependency to review for size and licence), and a template that keeps "To be confirmed" fields visible.

### Analytics on common gaps
- **Why.** Knowing which decisions are most often Missing (deadline, budget, content) would let BriefReady suggest better first questions.
- **Depends on.** Explicit opt-in, aggregation that stores counts per decision only (never request text), a retention limit, and a privacy notice update.
