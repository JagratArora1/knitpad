# Sync server image (M0 draft; built, run and deployed to Fly.io in M8, D62).
# fly.toml at the repo root deploys it; production stores everything in Neon Postgres (D30), so
# the SQLite path below only matters for a local run without SYNC_STORAGE=postgres.
#
# Build from the repo root so the workspace lockfile and packages/shared are in context:
#   docker build -f apps/sync/Dockerfile -t knitpad-sync .
#   docker run -p 8080:8080 -v knitpad-data:/data -e JWT_SECRET=... knitpad-sync

FROM node:24.22.1-bookworm-slim AS deps
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
# Every workspace manifest must be present for `npm ci` to accept the lockfile.
COPY packages/shared/package.json packages/shared/
COPY apps/sync/package.json apps/sync/
COPY apps/web/package.json apps/web/
COPY e2e/package.json e2e/
RUN npm ci --omit=dev --workspace @knitpad/sync --no-audit --no-fund

FROM node:24.22.1-bookworm-slim
ENV NODE_ENV=production \
    SYNC_HOST=0.0.0.0 \
    SYNC_PORT=8080 \
    SQLITE_PATH=/data/knitpad.sqlite
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY packages/shared ./packages/shared
COPY apps/sync/package.json ./apps/sync/package.json
COPY apps/sync/src ./apps/sync/src
RUN mkdir -p /data && chown node:node /data
USER node
EXPOSE 8080
# Node 24 runs the TypeScript sources directly (type stripping); there is no build step.
CMD ["node", "apps/sync/src/index.ts"]
