# Status

**Current milestone:** M1 (local-only editor, IndexedDB persistence, offline PWA). M0 is complete.
**Live:** https://knitpad-snowy.vercel.app (Vercel project `knitpad`): the M0 scaffold, local-only.

## Last session (2026-11-23): CD to Vercel (D19)

- `apps/web` deploys to Vercel from GitHub Actions only after `check` and `e2e` pass: pull request →
  preview, `main` → production, then `scripts/smoke-web.sh`. The Vercel project isn't connected to Git.
- `apps/web/vercel.json`: SPA fallback, cache headers (service worker files revalidate, hashed assets are
  immutable), CSP and other security headers. The start page says "in development" and that sync isn't
  available yet. `apps/sync` stays off Vercel (WebSockets, SQLite): Fly.io or Railway in M8.

## Next task (exact)

M1, first box in docs/PLAN.md: build `apps/web/src/lib/local-store/` with `openDoc(name)` returning
`{ doc, whenSynced, destroy }` on y-indexeddb, reference-counted per name, with `fake-indexeddb` tests for
write, destroy, reopen and same state. Install `@vite-pwa/assets-generator` (dev) at milestone start.

## Open issues

- `npm audit`: 13 moderate, dev or build-time only (D17 minimatch, D18 glob@11). Upgrade `eslint` to
  ≥ 10.15.0 and `typescript-eslint` to ≥ 8.73.0 once 14 days old (after 2026-11-27 and 2026-11-30).
- `apps/sync/Dockerfile` is untested (no Docker yet); verify in M8. PWA icons are SVG only until M1.
- The deployment serves source maps (`build.sourcemap: true`), so the web app's source is public.
- Windows: Playwright's teardown prints "Lifecycle script failed" after passing tests. Harmless (exit 0).

## Last verified (2026-11-23)

- Local: `npm run check:all` from a fresh clone (M0); this session, web tests, typecheck, lint, Prettier.
- Production (first deploy, remote Vercel build): `bash scripts/smoke-web.sh https://knitpad-snowy.vercel.app`
  passes all 24 checks; in Chromium the service worker controls the page, the shell reloads offline, and
  there are no CSP errors. Per-deployment URLs return 302 (Vercel Authentication); production is public.
- GitHub Actions run 45167932314 (36c8cf8): check and e2e green; deploys skipped with the no-token notice.

## Jagrat must do or decide

- Create a Vercel token and add it as the `VERCEL_TOKEN` repo secret, which turns on preview and production deploys.
- Before M4: pick the identity provider (GitHub OAuth app vs latchkey OIDC; ARCHITECTURE open question 1).
- Before M8: install Docker Desktop, choose sync hosting (Fly.io or Railway), generate a production `JWT_SECRET`.
