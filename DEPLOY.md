# Deploying BriefReady (Single-Service Render Guide)

BriefReady builds into a single Node/Express service where `server/index.js` serves both the built React frontend (`dist/`) and `/api/*` routes from the same origin, with PostgreSQL for optional `"Save brief"` persistence.

---

## 1. Single-Service Deploy on Render

### Step A — Create PostgreSQL Database on Render
1. In the Render Dashboard, click **New +** → **PostgreSQL**.
2. Name it `briefready-db`, choose your region and plan (Free or Starter), and click **Create Database**.
3. Copy the **Internal Database URL** (starts with `postgresql://...`).

### Step B — Create Web Service on Render
1. Click **New +** → **Web Service** and connect your GitHub repository (`hemanthreddy7132/breifready`).
2. Configure build & start settings:
   - **Runtime**: `Node` (Node 20+ per `package.json` `"engines"`)
   - **Build Command**: `npm ci && npm run build`
   - **Start Command**: `npm start` *(runs `node server/index.js`, binds `0.0.0.0:$PORT`)*
   - **Health Check Path**: `/api/health`
3. Configure **Environment Variables** in Render:

| Variable | Required in Prod? | Value / Description |
| --- | --- | --- |
| `NODE_ENV` | Yes | `production` |
| `DATABASE_URL` | Yes | Internal Database URL from Step A |
| `ALLOWED_ORIGINS` | Yes (unless `RENDER_EXTERNAL_URL` is set) | Exact public origin, e.g. `https://briefready.onrender.com` |
| `GEMINI_API_KEY` | Optional | Google AI Studio key (server-side only; app starts & runs locally without it) |
| `GEMINI_MODEL` | Optional | `gemini-flash-lite-latest` (default) |
| `OPENAI_API_KEY` | Optional | Alternative AI provider key if not using Gemini |
| `OPENAI_MODEL` | Optional | `gpt-4o-mini` (default) |
| `AI_TIMEOUT_MS` | Optional | `8000` |
| `AI_HEALTH_TTL_MS` | Optional | `600000` (caches `/api/health` AI probe for 10 minutes) |
| `AI_DAILY_CAP` | Optional | `200` (global daily cap on `/api/extract`) |
| `RATE_LIMIT_WINDOW_MS` | Optional | `60000` |
| `RATE_LIMIT_GENERAL_MAX` | Optional | `120` |
| `RATE_LIMIT_EXTRACT_MAX` | Optional | `10` (per-IP `/api/extract` cap per window) |
| `JSON_BODY_LIMIT` | Optional | `100kb` |
| `MAX_REQUEST_CHARS` | Optional | `25000` |
| `BRIEF_TTL_DAYS` | Optional | `30` |
| `CLEANUP_INTERVAL_MS` | Optional | `3600000` |
| `VITE_API_BASE_URL` | Leave unset / empty | Empty so frontend uses same-origin relative `/api/*` URLs |

4. Click **Deploy Web Service**.
   - On boot, `server/index.js` validates `DATABASE_URL` and `ALLOWED_ORIGINS`/`RENDER_EXTERNAL_URL`, applies `server/migrations/001_create_briefs.sql` automatically, and listens on `0.0.0.0:$PORT`.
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
- `POST` → `GET` → `DELETE` → `GET (404)` `/api/briefs` round-trip works against Render PostgreSQL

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
