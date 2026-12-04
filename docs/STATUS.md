# Status

**Current milestone:** M4 (workspaces, kanban board, share links, permissions, accounts), in progress: PRs 1 and 2 of 4 done (accounts and server workspaces, D48; the board, D49); PLAN boxes 1 to 4 ticked.
**Live:** https://knitpad.jagratarora.com, deployed by CI after every green push to `main`. Still local-only (no sync server until M8), so accounts aren't live there; boards are.
**Workflow (D41, D47):** a branch and pull request per planned group of tasks; codewarden reviews each PR; merged by fast-forward when CI is green.

## Last session (2026-12-04): M4 PRs 1 and 2 (#9 merged, #10)

- **Accounts (#9, D48):** own `/auth/*` routes on the sync server with no new dependencies; sign-up through an emailed link only; Google OIDC with PKCE; `workspaces` and `memberships`; publishing a workspace; roles from memberships on every connect. Neon needs `options=-c search_path` on its direct endpoint (found when a test run wrote into `public`; the tables were dropped).
- **Board (#10, D49):** our own fractional keys, random inside the gap so concurrent drops don't collide. `board.ts` operations come with unit, convergence and fast-check property tests. The board UI uses Pragmatic drag and drop 4.0.0 for the pointer and our own keyboard path (pick up, move, drop, cancel, announced). Boards are listed in the sidebar. The phone header no longer wraps.

## Next task (exact)

M4 PR 3, **Sharing** (PLAN boxes 5 to 7), branch `m4/sharing`:

- Share links: create (view or edit, optional expiry), list and revoke. The token is 32 random bytes, stored as SHA-256. `/s/$token` redemption issues a grant token that `onAuthenticate` checks against `share_links` on every connect.
- Read-only editor and board for viewers.
- An accessible share dialog (focus trap, labelled).
- "Sign out and clear local data on this device", with confirmation.

Then PR 4: the M4 e2e specs and acceptance (box 8).

## Open issues

- "Continue with Google" hasn't been tried against Google itself (it needs the redirect URI below); the tests use a fake provider. Real mail through Resend isn't exercised either (the default is the outbox).
- Fractional keys grow about one digit per 15 cards added at the same column end; there's no re-keying yet (D49).
- `npm audit` (build tools only): override terser 5.51.3 and cross-spawn 7.1.0 under the 14-day rule; check workbox-build with glob 13.0.7.
- Windows: run tests from `C:\…`, not `c:\…`; otherwise Vitest loads twice and jest-dom matchers vanish (SETUP.md). y-indexeddb logs an unhandled rejection when IndexedDB can't open (D25). The Dockerfile is untested (M8).

## Last verified (2026-12-04)

`npm run check:all` locally; Postgres contract suites on Neon (37/37); CI and codewarden on PRs #9 and #10.

## Jagrat must do or decide

- Add `http://localhost:1234/auth/google/callback` to the OAuth client's authorised redirect URIs, then publish the OAuth app.
- Before M8: put the sync host under jagratarora.com (same-site cookie, D48); set a production `JWT_SECRET`, its Google redirect URI, and `MAIL_TRANSPORT=resend`.
