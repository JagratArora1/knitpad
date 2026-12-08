# Status

**Current milestone:** M6 (on-device semantic search), not started. M5 ✅ once `m5/history` merges (its acceptance passes locally).
**Live:** https://knitpad.jagratarora.com, deployed by CI after every green push to `main`. Still local-only (no sync server until M8), so accounts, sharing and server versions aren't live there; boards and local versions are.
**Workflow (D41, D47, D53):** a branch and pull request per planned group of tasks; codewarden reviews each PR; merged by fast-forward when CI is green.

## Last session (2026-12-08): all of M5

- **Undo (D53, PR #15):** per-user undo for notes (TipTap's own) and boards (`createBoardUndoManager`, which works around two Yjs 13.6.33 defaults the property tests caught).
- **Versions (D54, PR #16):** full state copies with retention, on the server (stateless messages on the doc's connection) or in IndexedDB for local-only docs, behind one `VersionSource`.
- **History (D55, `m5/history`):** a History dialog for notes and boards: versions, naming, read-only preview, restore after a confirmation. Restore is a forward edit and one undo step (notes through the editor, boards via `restoreBoard`). M5 acceptance in `e2e/tests/history.spec.ts` (two browsers, note and board).

## Next task (exact)

1. Merge `m5/history` once CI and codewarden pass (fast-forward, D41); then M5 is done.
2. M6: decide its PR grouping (as D47, D53), install `@huggingface/transformers` 4.x under the 14-day rule, then box 1: the Web Worker spike (WebGPU with WASM fallback), measured model size and first-load time, and a model decision with its license. Serving the model from our own origin avoids a new CSP origin (Deployment rules).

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

`m5/versions` (PR #16): CI green (check and e2e). On `m5/history`: `npm run check` (383 unit tests, 20 Postgres ones skipped); the history e2e (2 of 2); board property tests with restore, 2 batches of 3,000 cases (`FC_RUNS=3000`).

## Jagrat must do or decide

- Nothing blocking. Optional: whether to report the Yjs `clear` bug upstream.
- Before M8: put the sync host under jagratarora.com (same-site cookie, D48); set a production `JWT_SECRET`, its Google redirect URI, and `MAIL_TRANSPORT=resend`.
