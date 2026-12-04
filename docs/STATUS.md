# Status

**Current milestone:** M4 (workspaces, kanban board, share links, permissions, accounts), in progress: PRs 1 and 2 of 4 merged (accounts, D48; board, D49); PR 3 (sharing, D50) open as #11 on branch `m4/sharing`; PLAN boxes 1 to 7 ticked on that branch.
**Live:** https://knitpad.jagratarora.com, deployed by CI after every green push to `main`. Still local-only (no sync server until M8), so accounts and sharing aren't live there; boards are.
**Workflow (D41, D47):** a branch and pull request per planned group of tasks; codewarden reviews each PR; merged by fast-forward when CI is green.

## Last session (2026-12-04): M4 PRs 1 to 3

- **#9 accounts (D48)** and **#10 board (D49)**: merged.
- **#11 sharing (D50)**, pushed and open, not merged: share links (view or edit, optional expiry, only the SHA-256 stored; checked on every connect; revoking closes the guest's connections at once and their device shows "Access ended"); read-only views for viewers; a native modal share dialog; "Sign out and clear this device". Checked in Chromium. It also fixes the old convergence flake: the specs typed before the title had focus.

## Next task (exact)

1. Check **PR #11**: CI and codewarden (`gh pr checks 11`, then the codewarden check run's summary). Fix real findings on `m4/sharing`. Once green, merge by fast-forward (`git fetch origin && git push origin m4/sharing:main`, then `git fetch origin main:main` and delete the branch).
2. Run the Postgres contract suite on Neon for migration 2. Set `TEST_DATABASE_URL` from `DATABASE_URL` and run `npx vitest run --project sync src/db/database.test.ts`; the suite uses Neon's direct endpoint. Confirm nothing is left in `public`.
3. Do **M4 PR 4, Acceptance** (box 8), branch `m4/acceptance`: Playwright specs in accounts mode (`knitpad:test-accounts`). The owner creates edit and view links; a view-link guest can't change the note (UI and server); an edit-link guest edits live; a board card moved concurrently by two contexts ends in one column; a revoked link stops working. Then the docs, M4 ✅, and STATUS naming M5.

## Open issues

- "Continue with Google" untested against Google itself; real Resend mail unexercised (the default is the outbox).
- Fractional keys grow about one digit per 15 cards at the same column end; no re-keying yet (D49).
- `npm audit` (build tools only): override terser 5.51.3 and cross-spawn 7.1.0 under the 14-day rule; check workbox-build with glob 13.0.7.
- Windows: run tests from `C:\…`, not `c:\…` (Vitest loads twice; SETUP.md). y-indexeddb logs an unhandled rejection when IndexedDB can't open (D25). The Dockerfile is untested (M8).

## Last verified (2026-12-04)

On `m4/sharing`, all three passed: unit tests (297), the build and bundle check, and the e2e suite once the two specs' focus race was fixed. The Postgres suites on Neon were last run before migration 2 (37/37).

## Jagrat must do or decide

- Google: the local redirect URI is added (2026-12-04); publish the OAuth app or add test users.
- Before M8: put the sync host under jagratarora.com (same-site cookie, D48); set a production `JWT_SECRET`, its Google redirect URI, and `MAIL_TRANSPORT=resend`.
