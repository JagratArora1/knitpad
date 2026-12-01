# Status

**Current milestone:** M2 (sync server, live collaboration, presence and cursors). M0, M1 and the design pass (D28) are complete.
**Live:** https://knitpad.jagratarora.com (also knitpad-snowy.vercel.app), deployed by CI after every green push to `main`.

## Last session (2026-12-01): M1, the local-only editor, and the design pass

- `lib/local-store`: `openDoc(name)` on y-indexeddb, reference-counted, closed 2 s after the last view
  (StrictMode-safe); `useYDoc`; `durablePersistence` falls back to memory (missing, failing or hung
  IndexedDB) with a visible warning and asks for `navigator.storage.persist()` on the first edit (D25).
- `packages/shared`: `createId`, the workspace index (convergence tests), workspace and note meta.
- Routes: `/` creates the default workspace; `/w/$workspaceId` sidebar with New note;
  `/w/$workspaceId/n/$docId` note page (D22). Editor: TipTap with Collaboration, `undoRedo: false`
  (verified in its source, D23), an ARIA toolbar, a title that is focused on new notes.
- PWA: PNG icons from `npm run icons -w @knitpad/web`, update prompt, online indicator (D24).
- Design pass (D28): tokens, Geist and Fraunces, View Transitions, light and dark, reviewed in screenshots.
- E2E: reload, offline reload, keyboard-only and axe (D26). ESLint 10.15 (D20). `VERCEL_TOKEN` set: CD runs.

## Next task (exact)

M2, fifth box: the sync client in the web app: one shared `HocuspocusProviderWebsocket`, one
`HocuspocusProvider` per open doc attached after IndexedDB `whenSynced`, an async token getter (dev token
for now), connection status in the UI; `VITE_SYNC_URL` unset means local-only. Done this session before it:
document store (D31), connect-token auth (D32), `/dev/token` (D33), origin check and message cap (D34).

## Open issues

- `npm audit`: minimatch 10.2.6 remains under jsx-a11y-x and workbox's glob (D17, D18, D20), dev or build only.
- y-indexeddb logs an unhandled rejection when IndexedDB can't open (D25). `apps/sync/Dockerfile` is
  untested (M8). Source maps are public. Windows: Playwright's teardown prints a harmless error.

## Last verified (2026-12-01)

- `npm run check:all` locally: 86 unit and 7 e2e tests pass. CI deploy run 46597793206 green; the custom domain serves HTTPS.

## Jagrat must do or decide

- Done 2026-12-01: Google OAuth client (project `knitpad`), Neon project `knitpad` (us-east-2), Resend with
  `mail.jagratarora.com` verified; all in the gitignored `.env`. In M4: add the redirect URI and publish the app.
- Before M8: choose sync hosting (US East, near Neon; no disk needed, D30) and a production `JWT_SECRET`.
