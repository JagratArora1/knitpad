# Status

**Current milestone:** M2 (sync server, live collaboration, presence and cursors). M0 and M1 are complete.
**Live:** https://knitpad-snowy.vercel.app, deployed by CI after every green push to `main`; `knitpad.jagratarora.com` has its DNS record (Vercel: configured correctly) and is waiting for its certificate.

## Last session (2026-12-01): M1, the local-only editor

- `lib/local-store`: `openDoc(name)` on y-indexeddb, reference-counted, closed 2 s after the last view
  (StrictMode-safe); `useYDoc`; `durablePersistence` falls back to memory (missing, failing or hung
  IndexedDB) with a visible warning and asks for `navigator.storage.persist()` on the first edit (D25).
- `packages/shared`: `createId`, the workspace index (convergence tests), workspace and note meta.
- Routes: `/` creates the default workspace; `/w/$workspaceId` sidebar with New note;
  `/w/$workspaceId/n/$docId` note page (D22). Editor: TipTap with Collaboration, `undoRedo: false`
  (verified in its source, D23), an ARIA toolbar, a title that is focused on new notes.
- PWA: PNG icons from `npm run icons -w @knitpad/web`, update prompt, online indicator (D24).
- E2E: reload, offline reload, keyboard-only and axe (D26). ESLint 10.15 (D20). `VERCEL_TOKEN` set: CD runs.

## Next task (exact)

M2, first box: `DocumentStore` interface plus a SQLite implementation on `node:sqlite` (WAL, `documents`
table), wired through `@hocuspocus/extension-database`; tests for the round trip and for state surviving a
server restart. First check whether `@hocuspocus/*` 4.8.0 needs an upgrade (14-day rule).

## Open issues

- Once `knitpad.jagratarora.com` serves HTTPS: point `PRODUCTION_URL` in `ci.yml`, README and this file at it.
- `npm audit`: minimatch 10.2.6 remains under jsx-a11y-x and workbox's glob (D17, D18, D20), dev or build only.
- y-indexeddb logs an unhandled rejection when IndexedDB can't open (D25). `apps/sync/Dockerfile` is
  untested (M8). Source maps are public. Windows: Playwright's teardown prints a harmless error.

## Last verified (2026-12-01)

- `npm run check:all` locally: 86 unit and 7 e2e tests pass. Production smoke on knitpad-snowy: all pass.

## Jagrat must do or decide

- Before M4: pick the identity provider (GitHub OAuth app vs latchkey OIDC; ARCHITECTURE open question 1).
- Before M8: choose sync hosting (it needs WebSockets and a disk for SQLite) and generate a production `JWT_SECRET`.
