# Status

**Current milestone:** M1 (local-only editor, IndexedDB persistence, offline PWA). M0 is complete.

## Last session (2026-11-23): M0 setup

- Monorepo scaffolded: `apps/web`, `apps/sync`, `packages/shared`, `e2e`; all M1–M2 dependencies installed
  under the 14-day rule (cutoff 2026-11-09); exact versions; lockfile committed.
- Smoke tests: Yjs convergence, shared doc names and permissions, sync config and `/health`, app shell,
  Playwright shell + manifest + sync health. CI workflow written (`npm run check` + e2e job).
- Docs written: README, CLAUDE.md, PLAN, ARCHITECTURE, DECISIONS (D1–D18).

## Next task (exact)

M1, first box in docs/PLAN.md: build `apps/web/src/lib/local-store/` with `openDoc(name)` returning
`{ doc, whenSynced, destroy }` on y-indexeddb, reference-counted per name, with `fake-indexeddb` tests for
write, destroy, reopen and same state. Install `@vite-pwa/assets-generator` (dev) at milestone start.

## Open issues

- **CI not on GitHub yet:** the commit adding `.github/workflows/ci.yml` exists only in the local clone
  (`C:\Users\hp\Downloads\knitpad`) because the gh token lacks the `workflow` scope. Once it is pushed,
  confirm the first Actions run is green.
- `npm audit`: 13 moderate findings, all dev or build-time only: `minimatch` via ESLint tooling (D17) and
  deprecated `glob@11` via workbox-build (D18). Upgrade `eslint` to ≥ 10.15.0 and `typescript-eslint` to
  ≥ 8.73.0 once they are 14 days old (after 2026-11-27 and 2026-11-30).
- `apps/sync/Dockerfile` is untested (no Docker yet); verify in M8.
- PWA icons are SVG only; PNG icons for full installability come in M1.

## Last verified (2026-11-23, fresh clone in C:\Users\hp\Downloads\knitpad)

- `npm ci`, `npm run check` (format, lint, typecheck, unit tests, build), `npm run test:e2e`: all passing.

## Jagrat must do or decide

- Run `gh auth refresh -h github.com -s workflow`, then `git push` in `C:\Users\hp\Downloads\knitpad`
  to publish the CI commit. Otherwise nothing blocks M1–M3. Docker Desktop is needed only in M8.
- Before M4: pick the identity provider (GitHub OAuth app vs latchkey OIDC; ARCHITECTURE open question 1).
- Before M8: choose and sign up for hosting (Fly.io or Railway for sync; Cloudflare Pages or Vercel for web)
  and generate a production `JWT_SECRET`.
