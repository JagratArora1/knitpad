# Status

**Current milestone:** M3 (offline edits, reconnect, convergence and property tests). M0, M1, the design pass (D28) and M2 are complete.
**Live:** https://knitpad.jagratarora.com (also knitpad-snowy.vercel.app), deployed by CI after every green push to `main`.

## Last session (2026-12-01): M1, the design pass and M2

- M1 local-only editor (D20–D27) and the design pass (D28), live at https://knitpad.jagratarora.com.
- M2: document store, SQLite for dev and Neon Postgres for production (D30, D31); connect-token auth with
  server-side read-only viewers (D32); `/dev/token` (D33); origin check and 4 MiB message cap (D34); web
  sync client (D35); presence with named carets and avatars (D36); two-person e2e (D37); localhost
  latency p50 1.578 ms, p95 3.162 ms over 1,000 edits (D38, `bench/results/`).
- Accounts chosen: email and password plus Google (D29); Google client, Neon and Resend set up in `.env`.

## Next task (exact)

M3, first box: sync status "Offline, N changes not synced" / "All changes synced" from the provider's
unsynced-changes events (verify the 4.x API), with tests. Install `fast-check` at M3 start (14-day rule).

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
