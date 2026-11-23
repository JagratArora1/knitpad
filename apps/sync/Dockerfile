# Sync server image for Fly.io / Railway (milestone M8).
# UNTESTED in M0: Docker is not installed on the dev machine. Build and run it
# in M8 before relying on it (docs/PLAN.md, M8).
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
