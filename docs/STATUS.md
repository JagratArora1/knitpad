# Status

**Current milestone:** M4 (workspaces, kanban board, share links, permissions, accounts), not started: **paused after M3 until Jagrat says to continue.** M0 to M3 and the design pass are complete.
**Live:** https://knitpad.jagratarora.com, deployed by CI after every green push to `main`.
**Workflow (from 2026-12-02, D41):** a branch and pull request per task; codewarden reviews each PR; merged by fast-forward when CI is green.

## Last session (2026-12-02): M3, complete

M3 acceptance met (D39 to D46): property suites 200 runs each in CI; convergence suite 20/20 with no retries
locally and in CI. PRs #1 to #7, each reviewed by codewarden. Found and fixed: remote changes could reset
headings (`KeepRemoteBlocks`). The app reconnects at once when back online.

## Next task (exact)

Only when Jagrat says continue, in a fresh session. M4 runs as four PRs (D47), each with tests and docs:

1. **Accounts and server workspaces** (boxes 1 and 2): choose the auth approach and password hash (DECISIONS);
   sign-up and sign-in, Resend mails, Google OAuth on the sync server (`/auth/*`), session cookie,
   `/auth/token`; `users`, `workspaces`, `memberships`; roles from membership; "publish this local workspace".
   First give Jagrat the exact local Google redirect URI to add.
2. **Board** (boxes 3 and 4): fractional-index and drag-and-drop libraries (14-day rule, DECISIONS), board
   operations with fast-check, board UI with a full keyboard path.
3. **Sharing** (boxes 5 to 7): share links, read-only UX and share dialog, sign out and clear this device.
4. **Acceptance** (box 8): M4 e2e specs, docs, M4 ✅.

## Open issues

- `npm audit` (advisories of 2026-12-01), dev and build tools only: cross-spawn 7.0.6 (critical, Windows),
  terser 5.51.2, glob 11.1.0, minimatch. Override when fixes clear the 14-day rule: terser 5.51.3 on 2026-12-04,
  cross-spawn 7.1.0 on 2026-12-12; glob 13.0.7 needs a check that workbox-build works with it.
- y-indexeddb logs an unhandled rejection when IndexedDB can't open (D25). `apps/sync/Dockerfile` is untested
  (M8). Source maps are public. Windows: Playwright's teardown prints a harmless error.

## Last verified (2026-12-02)

`npm run check:all` locally before each M3 PR; CI and codewarden green on PRs #1 to #7.

## Jagrat must do or decide

- In M4: add the Google redirect URI and publish the OAuth app. Before M8: choose sync hosting (US East,
  near Neon; no disk needed, D30) and a production `JWT_SECRET`.
