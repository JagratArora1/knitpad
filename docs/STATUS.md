# Status

**Current milestone:** M4 (workspaces, kanban board, share links, permissions, accounts), in progress: PR 1 of 4 (accounts and server workspaces, D48) done; PLAN boxes 1 and 2 ticked.
**Live:** https://knitpad.jagratarora.com, deployed by CI after every green push to `main`. Still local-only (no sync server until M8), so accounts aren't live there.
**Workflow (D41, D47):** a branch and pull request per planned group of tasks; codewarden reviews each PR; merged by fast-forward when CI is green.

## Last session (2026-12-04): M4 PR 1, accounts and server workspaces (PR #9)

- Sync server: own `/auth/*` routes, no new dependencies (D48). argon2id built into Node; hashed session cookies (HttpOnly, SameSite=Lax); a sign-up becomes a user only through its emailed link; Google OIDC with PKCE, state and nonce (jose); Resend through `fetch`, or the dev outbox (`GET /dev/outbox`); rate limits; every POST needs an allowed Origin and JSON.
- `workspaces` and `memberships`; publishing a workspace with `POST /workspaces`; `onAuthenticate` gets roles from memberships. Grant tokens from `/dev/token` count only with DEV_AUTH.
- Web: sign-in, sign-up, email-link and reset pages, the header account menu, a publish panel in the sidebar, and synced workspaces on the start page. Sync follows the account without reloads (`SyncAccess`).
- Found and fixed: Neon ignores a `search_path` startup parameter, so the first Postgres test run wrote into `public`. The tables were dropped at once, and the store now refuses to open on the wrong schema (D48).

## Next task (exact)

M4 PR 2, **Board** (PLAN boxes 3 and 4), branch `m4/board`. Choose, or write, a fractional-index library and a drag-and-drop library (ARCHITECTURE open question 4), following the 14-day rule, with DECISIONS entries. Add the `packages/shared/src/board.ts` operations with unit and fast-check property tests. Build the board UI at `/w/$workspaceId/b/$docId`, with a full keyboard path and `aria-live` announcements. After that: PR 3, sharing (boxes 5 to 7); PR 4, the M4 e2e specs and acceptance (box 8).

## Open issues

- "Continue with Google" hasn't been tried against Google itself: it needs the redirect URI below. Unit and route tests use a fake provider. Real mail through Resend isn't exercised either (the default is the outbox).
- `npm audit` (2026-12-01 advisories, build tools only): override terser 5.51.3 (from 2026-12-04) and cross-spawn 7.1.0 (from 2026-12-12) under the 14-day rule, then check that workbox-build works with glob 13.0.7.
- y-indexeddb logs an unhandled rejection when IndexedDB can't open (D25). `apps/sync/Dockerfile` is untested (M8). Source maps are public. On Windows, Playwright's teardown prints a harmless error.

## Last verified (2026-12-04)

- `npm run check:all` locally.
- The Postgres contract suites against Neon: 37 of 37 passed, and nothing was left behind.
- CI and codewarden on PR #9.

## Jagrat must do or decide

- Add `http://localhost:1234/auth/google/callback` to the Google OAuth client's authorised redirect URIs, then publish the OAuth app.
- Before M8:
  - Put the sync host under jagratarora.com, so the session cookie is same-site (D48).
  - Set a production `JWT_SECRET`, its Google redirect URI, and `MAIL_TRANSPORT=resend`.
