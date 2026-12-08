# Status

**Current milestone:** M5 (version history, snapshots, undo), in progress: box 1 of 5 done on `m5/undo` (D53). M4 ✅.
**Live:** https://knitpad.jagratarora.com, deployed by CI after every green push to `main`. Still local-only (no sync server until M8), so accounts and sharing aren't live there; boards are.
**Workflow (D41, D47, D53):** a branch and pull request per planned group of tasks; codewarden reviews each PR; merged by fast-forward when CI is green.

## Last session (2026-12-08): M5 box 1, per-user undo

- **M5's PRs (D53):** `m5/undo` (box 1), `m5/versions` (boxes 2 to 4), `m5/history` (box 5 and the acceptance test).
- **Notes:** TipTap Collaboration's undo already tracks only this editor's own edits; now proven with two live-synced headless editors (`editor-undo.test.ts`, mutation-checked).
- **Boards:** `createBoardUndoManager` in `packages/shared`; Undo and Redo buttons and Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z, Ctrl+Y (not in text fields or dialogs), announced. The property tests found that Yjs 13.6.33's defaults lose cards (a won move undone; a delete undone after a concurrent move) and can throw inside Yjs (its `clear` releases items older steps need), so the board's manager sets `ignoreRemoteMapChanges` and overrides `clear`. Each fix is pinned by a test that fails without it. One step per change (`captureTimeout: 0`).

## Next task (exact)

1. Merge `m5/undo` once CI and codewarden pass (fast-forward, D41).
2. Start `m5/versions`: PLAN M5 box 2, decide the snapshot strategy (ARCHITECTURE open question 2; note Yjs snapshots need `gc: false`, D53's garbage-collection finding), record it, then boxes 3 and 4.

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

On `m5/undo`: `npm run check:all` (350 unit tests, 19 Postgres ones skipped; build; 16 of 16 e2e). Board property tests: 3 batches of 5,000 cases each pass (`FC_RUNS=5000`).

## Jagrat must do or decide

- M5's PR grouping (D53): proceeding with it unless regrouped.
- Whether to report the Yjs `clear` bug upstream.
- Before M8: put the sync host under jagratarora.com (same-site cookie, D48); set a production `JWT_SECRET`, its Google redirect URI, and `MAIL_TRANSPORT=resend`.
