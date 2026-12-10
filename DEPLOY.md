# Deploying BriefReady

BriefReady is intentionally split so the **static frontend** works standalone even if the backend or database is offline, while the **Node/Express backend + PostgreSQL** adds optional server-side AI extraction and expiring "Save brief" links.

---

## 1. Frontend Deployment (Static Site)
Host `dist/` on any static CDN (Vercel, Netlify, Cloudflare Pages, GitHub Pages):

1. Build locally or in CI:
   ```bash
   npm ci
   npm run build
   ```
2. Set the build environment variable (if using a separate backend domain):
   ```env
   VITE_API_BASE_URL=https://api.yourdomain.com
   ```
   *(Leave `VITE_API_BASE_URL` empty if your reverse proxy serves `/api/*` on the same domain.)*
3. Configure your static host:
   - **Build command**: `npm run build`
   - **Output directory**: `dist`
   - Enforce **HTTPS** (default on Vercel/Netlify/Cloudflare).

---

## 2. Backend Deployment (Docker / Small VPS / Railway / Fly.io / Render)

### Option A: Build & Run with Docker
1. Build the backend image from the repository root:
   ```bash
   docker build -t briefready-api .
   ```
2. Run with environment variables (never bake secrets into the image):
   ```bash
   docker run -d \
     --name briefready-api \
     -p 8787:8787 \
     -e NODE_ENV=production \
     -e PORT=8787 \
     -e ALLOWED_ORIGINS=https://your-frontend.example.com \
     -e DATABASE_URL=postgresql://user:password@db-host:5432/briefready \
     -e GEMINI_API_KEY=your_server_key_here \
     briefready-api
   ```

### Option B: Small VPS (Node 20 + Reverse Proxy with HTTPS)
1. Install Node.js 20+ and copy the repo (`package.json`, `package-lock.json`, `server/`, `src/engine/validator.js`, `src/data/decisionList.js`).
2. Install production dependencies:
   ```bash
   npm ci --omit=dev
   ```
3. Create `/etc/briefready.env` (never commit `.env` to git; see `.env.example`):
   ```env
   NODE_ENV=production
   PORT=8787
   ALLOWED_ORIGINS=https://your-frontend.example.com
   DATABASE_URL=postgresql://briefready:strong_password@127.0.0.1:5432/briefready
   # Optional AI key (either Gemini or OpenAI)
   GEMINI_API_KEY=
   OPENAI_API_KEY=
   RATE_LIMIT_WINDOW_MS=60000
   RATE_LIMIT_GENERAL_MAX=120
   RATE_LIMIT_EXTRACT_MAX=15
   BRIEF_TTL_DAYS=30
   ```
4. Place Caddy or Nginx in front with TLS (Let's Encrypt) proxying `https://api.yourdomain.com` → `http://127.0.0.1:8787`.

---

## 3. PostgreSQL Setup (Optional "Save brief" Feature)
1. Provision PostgreSQL 16+ (managed Postgres or local via `docker compose up -d postgres`).
2. Run the SQL migration once (also runs automatically on server startup if `DATABASE_URL` is reachable):
   ```bash
   npm run migrate
   ```
3. Verify `server/migrations/001_create_briefs.sql` created the `briefs` table with indexes on `token` and `expires_at`.
4. The backend runs a periodic cleanup job (`CLEANUP_INTERVAL_MS`, default 1 hour) that deletes rows where `expires_at <= NOW()` (30-day default TTL).

---

## 4. CORS, HTTPS & Verification Checklist
- `ALLOWED_ORIGINS` **must** match the exact `https://` origin of your deployed static frontend (comma-separated if multiple).
- Verify `GET https://api.yourdomain.com/api/health` returns `200 OK` with expected `database.available` and `ai.available` flags.
- Confirm `GET https://your-frontend.example.com` shows `Backend: Online (...)` in the header pill.
- Keep `GEMINI_API_KEY` / `OPENAI_API_KEY` and `DATABASE_URL` strictly in platform/VPS environment secrets, never in `VITE_*` variables.
