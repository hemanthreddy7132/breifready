# Deploying BriefReady (Single-Service Render Guide)

BriefReady builds into a single Node/Express service where `server/index.js` serves both the built React frontend (`dist/`) and `/api/*` routes from the same origin, with PostgreSQL for optional `"Save brief"` persistence.

---

## 1. Single-Service Deploy on Render

### Step A — Create the PostgreSQL database on Neon
1. Create a Neon project (any region close to the Render service).
2. Copy the connection string. It includes `sslmode=require`; keep that.
3. Nothing else is needed: the server creates the tables at start-up (see Step B). The live app uses Neon; the tests also run on PostgreSQL 18.

### Step B — Create the Web Service on Render
1. Click **New +** → **Web Service** and connect the GitHub repository (`hemanthreddy7132/breifready`).
2. Choose the **Docker** runtime. The `Dockerfile` builds the frontend into `dist/` in a first stage, then runs `node server/index.js`, listening on `$PORT` (8787 unless Render sets it), with `NODE_ENV=production` in the second stage. Set **Health Check Path** to `/api/health`.
3. Configure **Environment Variables** in Render:

| Variable | Required in Prod? | Value / Description |
| --- | --- | --- |
| `NODE_ENV` | Set by the Dockerfile | `production` |
| `DATABASE_URL` | Yes | Neon connection string from Step A |
| `ALLOWED_ORIGINS` | Only if not on Render | Render sets `RENDER_EXTERNAL_URL`, which is allowed automatically; elsewhere give the exact public origin |
| `AI_PROVIDERS` | Optional | `gemini,groq` to try Gemini first and Groq when it fails (default `gemini`; a provider without a key is skipped) |
| `GEMINI_API_KEY` | Optional | Google AI Studio key (server-side only; app starts & runs locally without it) |
| `GROQ_API_KEY` | Optional | Groq key (server-side only) |
| `GROQ_MODEL` | Optional | `openai/gpt-oss-120b` (default) |
| `GEMINI_MODEL` | Optional | `gemini-flash-lite-latest` (default) |
| `GEMINI_FALLBACK_MODEL` | Optional | `gemini-flash-latest` (default; empty disables the fallback) |
| `QN_RETENTION_DAYS` | Optional | `7` (days the owner can read answers after a questionnaire link expires) |
| `AI_TIMEOUT_MS` | Optional | `8000` |
| `AI_PROVIDER_TIMEOUT_MS` / `AI_TOTAL_TIMEOUT_MS` | Optional | `9000` / `19000` (keeps the provider chain under about 20 s) |
| `AI_HEALTH_TTL_MS` | Optional | `600000` (caches `/api/health` AI probe for 10 minutes) |
| `AI_DAILY_CAP` | Optional | `200` (global daily cap on AI provider calls, all providers together) |
| `RATE_LIMIT_WINDOW_MS` | Optional | `60000` |
| `RATE_LIMIT_GENERAL_MAX` | Optional | `120` |
| `RATE_LIMIT_EXTRACT_MAX` | Optional | `10` (per-IP `/api/extract` cap per window) |
| `JSON_BODY_LIMIT` | Optional | `100kb` |
| `MAX_REQUEST_CHARS` | Optional | `25000` |
| `BRIEF_TTL_DAYS` | Optional | `30` |
| `CLEANUP_INTERVAL_MS` | Optional | `3600000` |
| `VITE_API_BASE_URL` | Leave unset / empty | Empty so frontend uses same-origin relative `/api/*` URLs |

4. Click **Deploy Web Service**.
   - On boot, `server/index.js` validates `DATABASE_URL` and `ALLOWED_ORIGINS`/`RENDER_EXTERNAL_URL`, applies every file in `server/migrations/` in order (`001_create_briefs.sql`, `002_create_questionnaires.sql`, `003_hash_brief_tokens.sql`; all safe to run again) automatically, and listens on `0.0.0.0:$PORT`.
   - Note: Never commit `.env` or put API keys in `VITE_*` variables.

### Step C — Post-Deploy Smoke Verification
Once Render finishes deploying, run from your local terminal against the live URL:
```bash
node scripts/post-deploy-smoke.mjs https://your-service.onrender.com
```
This verifies:
- `GET /` returns `200` (SPA HTML)
- `GET /api/health` returns `200` with live database and AI probe status
- `POST /api/extract` succeeds (`200` if AI is available, `503` if unconfigured)
- `POST` → `GET` → `DELETE` → `GET (404)` `/api/briefs` round-trip works against the production database
- `robots.txt` disallows `/q/` and `/owner/`; a questionnaire is created, viewed (no decision keys, `noindex`, no cookies), a guessed token gets `404`, an empty submission `400`, one submission `201` then `409`, the owner sees it, revokes it (`410` for the client) and deletes it (`404`). It fails with "Has migration 002 been run?" if the questionnaire tables are missing.

---

## 2. Docker Deployment (Alternative VPS / Container)
If deploying the backend container standalone or with `dist/` built inside:
```bash
docker build -t briefready-api .
docker run -d \
  --name briefready-api \
  -p 8787:8787 \
  -e NODE_ENV=production \
  -e PORT=8787 \
  -e ALLOWED_ORIGINS=https://your-domain.example.com \
  -e DATABASE_URL=postgresql://user:password@db-host:5432/briefready \
  briefready-api
```
Place Caddy or Nginx in front for HTTPS TLS termination.

---

## 3. Local Development Setup
- Frontend + backend together (`http://localhost:5173` proxying `/api` to `http://127.0.0.1:8787`):
  ```bash
  npm run dev:all
  ```
- Local Postgres (Docker) + migration:
  ```bash
  docker compose up -d postgres
  npm run migrate
  ```

---

## 4. Migration 002 — client questionnaires (Round 3, Stage 3)

`server/migrations/002_create_questionnaires.sql` adds two tables, `questionnaires` and `questionnaire_answers` (with `ON DELETE CASCADE`), plus unique indexes on the client and owner token hashes and an index on `expires_at`. It only adds new objects; `briefs` (001) is untouched, so the code already live keeps working before and after it runs. Every statement uses `IF NOT EXISTS`, so it is safe to run more than once.

Run it on the production database **before** deploying Stage 3 (the server also applies it at boot, where it is then a no-op). From the repository root on the `round3` branch, in PowerShell, with the production connection string in an environment variable for this window only:

```powershell
$env:PROD_DATABASE_URL = '<paste the Neon connection string>'
& "C:\Program Files\PostgreSQL\18\bin\psql.exe" $env:PROD_DATABASE_URL -v ON_ERROR_STOP=1 -f server/migrations/002_create_questionnaires.sql
```

Check it worked (expect `questionnaire_answers` and `questionnaires`):

```powershell
& "C:\Program Files\PostgreSQL\18\bin\psql.exe" $env:PROD_DATABASE_URL -tAc "SELECT table_name FROM information_schema.tables WHERE table_name LIKE 'questionnaire%' ORDER BY 1"
```

Rollback (deletes every questionnaire and answer; `briefs` is not affected):

```sql
DROP TABLE IF EXISTS questionnaire_answers;
DROP TABLE IF EXISTS questionnaires;
```

Tests never use `DATABASE_URL`. The real-PostgreSQL tests (`npm run test:pg`) and the e2e server use `TEST_DATABASE_URL` only, and refuse to run if it equals `DATABASE_URL` (from the environment or `.env`).

## 5. Migration 003 — hashed saved-brief tokens (Round 3, Stage 6)

`server/migrations/003_hash_brief_tokens.sql` adds `briefs.token_hash` (SHA-256 of the token), fills it for every existing row, adds a trigger that fills it whenever a row is written with a plain token, makes `briefs.token` nullable, and adds a unique index and a check that every row has a 32-byte hash. It is backward compatible with the code deployed before it: that code still writes and reads `briefs.token`, its new rows get a hash from the trigger, and every link saved before or during the deploy keeps working with the new code (tested in `tests/briefTokens.pg.test.js` with the old code's exact SQL). Safe to run more than once.

Run it on the production database **before** merging the code that needs it (the server also applies it at boot, where it is then a no-op). From the repository root on the `round3` branch, in PowerShell:

```powershell
$env:PROD_DATABASE_URL = '<paste the Neon connection string>'
& "C:\Program Files\PostgreSQL\18\bin\psql.exe" $env:PROD_DATABASE_URL -v ON_ERROR_STOP=1 -f server/migrations/003_hash_brief_tokens.sql
```

Check it worked (expect `0`: no row without a hash, and the trigger listed):

```powershell
& "C:\Program Files\PostgreSQL\18\bin\psql.exe" $env:PROD_DATABASE_URL -tAc "SELECT count(*) FROM briefs WHERE token_hash IS NULL"
& "C:\Program Files\PostgreSQL\18\bin\psql.exe" $env:PROD_DATABASE_URL -tAc "SELECT tgname FROM pg_trigger WHERE tgname = 'briefs_fill_token_hash'"
```

Rows saved before the new code is live keep their plain token in `briefs.token` until they expire (at most 30 days); nothing reads it any more. Rollback, only while the old code is still live (after the new code has saved briefs with `token` NULL, the old code cannot open them):

```sql
DROP TRIGGER IF EXISTS briefs_fill_token_hash ON briefs;
DROP FUNCTION IF EXISTS briefs_fill_token_hash();
ALTER TABLE briefs DROP CONSTRAINT IF EXISTS briefs_token_hash_valid;
DROP INDEX IF EXISTS idx_briefs_token_hash;
ALTER TABLE briefs DROP COLUMN IF EXISTS token_hash;
```
