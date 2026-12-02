# Status

**Current milestone:** M4 (workspaces, kanban board, share links, permissions, accounts), not started: **paused after M3 until Jagrat says to continue.** M0 to M3 and the design pass are complete.
**Live:** https://knitpad.jagratarora.com, deployed by CI after every green push to `main`.
**Workflow (from 2026-12-02, D41):** a branch and pull request per task; codewarden reviews each PR; merged by fast-forward when CI is green.

## This session (2026-12-02): M3, complete

M3 acceptance met: property suites run 200 times each in CI and pass; the convergence suite passed 10 times
each with no retries locally (20/20) and in CI (PR #5). Seven PRs (#1 to #7), each reviewed by codewarden.

- `fast-check` 4.10.2 (D40); status pill "All changes synced" / "Offline, N changes not synced" (D39).
- Property tests on raw Yjs (D42) and real TipTap editors (D43), 200 runs each in CI; `FC_SEED` replays.
- They found a real bug: TipTap's select-all reset fired on remote changes; fixed by `KeepRemoteBlocks`.
- Test hook `window.__knitpad` (D44), in Playwright's builds only; `check:bundle` and the smoke check guard it.
- Convergence e2e (D45): 3 people offline, random reconnect order, server killed and restarted. The app
  reconnects at once on `online`. Long divergence (D46): 2,000 missed edits caught up in p50 108 ms.

## Next task (exact)

When Jagrat says continue: M4, first box (accounts: email and password plus Google, D29; install M4's
listed dependencies first under the 14-day rule).

## Open issues

- `npm audit` (advisories of 2026-12-01), dev and build tools only: cross-spawn 7.0.6 (critical, Windows),
  terser 5.51.2, glob 11.1.0, minimatch. Override when fixes clear the 14-day rule: terser 5.51.3 on 2026-12-04,
  cross-spawn 7.1.0 on 2026-12-12; glob 13.0.7 needs a check that workbox-build works with it.
- y-indexeddb logs an unhandled rejection when IndexedDB can't open (D25). `apps/sync/Dockerfile` is untested
  (M8). Source maps are public. Windows: Playwright's teardown prints a harmless error.

## Last verified (2026-12-02)

- `npm run check:all` locally before each M3 PR; CI and codewarden green on PRs #1 to #7.

## Jagrat must do or decide

- In M4: add the Google redirect URI and publish the OAuth app. Before M8: choose sync hosting (US East,
  near Neon; no disk needed, D30) and a production `JWT_SECRET`.
