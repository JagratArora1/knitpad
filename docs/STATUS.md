# Status

**Current milestone:** M5 (version history, snapshots, undo), in progress: boxes 1 to 4 of 5 done (box 1 merged; 2 to 4 on `m5/versions`, D54). M4 ✅.
**Live:** https://knitpad.jagratarora.com, deployed by CI after every green push to `main`. Still local-only (no sync server until M8), so accounts and sharing aren't live there; boards are.
**Workflow (D41, D47, D53):** a branch and pull request per planned group of tasks; codewarden reviews each PR; merged by fast-forward when CI is green.

## Last session (2026-12-08): M5 boxes 1 to 4

- **Box 1, per-user undo (D53, merged as PR #15):** notes via TipTap's own undo (proven per-user with two synced editors); boards via `createBoardUndoManager`, which works around Yjs 13.6.33 losing cards and throwing on `clear` (found by the property tests).
- **Boxes 2 to 4, versions (D54):** full state copies with retention (named kept; automatic: newest, hourly for a day, daily for 30 days), never twice for the same state. Server: `versions` table in both stores, `versions/version-service.ts`, Hocuspocus stateless messages on the doc's own connection (viewers read, can't name). Local-only docs: the same rules in IndexedDB (`knitpad:versions`), deleted by "clear this device". One `VersionSource` API (`apps/web/src/lib/versions`) for box 5.

## Next task (exact)

1. Merge `m5/versions` once CI and codewarden pass (fast-forward, D41).
2. `m5/history`, PLAN M5 box 5: a history panel for notes and boards on `useVersionSource` (list, name a version, read-only preview), restore as a forward edit (ARCHITECTURE, Restore a version) that undo reverts; then the M5 acceptance e2e (restore on one client reaches the other; undo reverts it).

## Open issues

- The editor keeps y-prosemirror's undo with Yjs's defaults; the two Yjs issues could in principle reach it (D53). Not seen; the editor property test doesn't undo yet.
- Yjs's `clear` bug isn't reported upstream (a public post: Jagrat's call).
- Real Resend mail unexercised (the default is the outbox). Google sign-in works locally; production needs its redirect URI (M8).
- Fractional keys grow about one digit per 15 cards at the same column end; no re-keying yet (D49).
- `npm audit` (build tools only): override terser 5.51.3 and cross-spawn 7.1.0 under the 14-day rule; check workbox-build with glob 13.0.7.
- Windows: run Vitest from `C:\…`, not `c:\…` (SETUP.md). y-indexeddb logs an unhandled rejection when IndexedDB can't open (D25). The Dockerfile is untested (M8).
- A click within about 300 ms of a route change is lost to the view transition (D51, ARCHITECTURE).
- PLAN M8's portfolio path (`C:\Users\hp\Downloads\Jagrat_Portfolio`) doesn't exist on this PC; find the repo before M8.

## Last verified (2026-12-08)

On `m5/versions`: `npm run check:all` (see the PR's CI for the final counts). Board property tests: 3 batches of 5,000 cases each pass (`FC_RUNS=5000`).

## Jagrat must do or decide

- Nothing blocking. Optional: whether to report the Yjs `clear` bug upstream.
- Before M8: put the sync host under jagratarora.com (same-site cookie, D48); set a production `JWT_SECRET`, its Google redirect URI, and `MAIL_TRANSPORT=resend`.
