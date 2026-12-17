# Stage 1: Build the static frontend (dist/)
FROM node:20-alpine AS builder

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY index.html vite.config.js ./
COPY src ./src
# Static files Vite copies into dist/ as-is (robots.txt keeps /q/ and /owner/ out of search engines).
COPY public ./public
# The in-app Accuracy panel imports the committed benchmark results at build time.
COPY benchmark/results.json ./benchmark/results.json
RUN npm run build

# Stage 2: Production runtime serving both dist/ and /api/*
FROM node:20-alpine

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY server ./server
COPY src/engine/validator.js ./src/engine/validator.js
COPY src/engine/contextGuard.js ./src/engine/contextGuard.js
COPY src/data/decisionList.js ./src/data/decisionList.js
COPY src/engine/questionnaireLimits.js ./src/engine/questionnaireLimits.js
COPY --from=builder /app/dist ./dist

ENV NODE_ENV=production
ENV PORT=8787
ENV HOST=0.0.0.0

EXPOSE 8787

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 8787) + '/api/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "server/index.js"]
