# Status

**Current milestone:** none: the project is complete (2026-12-10). M0 to M8 are ticked: live site and sync, production smoke, write-up, portfolio card, narrated demo video, and the NVDA pass.
**Live:** https://knitpad.jagratarora.com (web, deployed by CI after every green push to `main`); https://knitpad-sync.jagratarora.com (sync server on Fly.io, deployed by hand, D62).
**Repo:** public since 2026-12-10 (D66).
**Workflow (D41, D47, D53, D56, D59):** a branch and pull request per change; codewarden reviews each PR; merged by fast-forward when CI is green.

## Last sessions (2026-12-08 to 10)

- **M7 (#21 to #23, D59 to D61):** large-note and sync fan-out numbers, lazy routes, bundle budgets, a per-socket rate limit; axe in 26 states with zero violations; `docs/A11Y.md`.
- **M8 (#24 to #31, D62 to D66):** Fly.io and Neon; account deletion; `npm run test:production` on the live site (p50 356.7 ms, p95 468.5 ms); write-up and portfolio card; narrated demo video (`e2e/demo`, published on jagratarora.com); repo made public after a gitleaks scan.
- **NVDA pass (#32, #33, this PR, D67):** NVDA 2026.3 itself, driven by Guidepup (`npm run test:nvda`), heard every item of the A11Y.md checklist on the live site. It found two problems, both fixed: "Version restored" was never spoken (now 500 ms after the dialog closes), and a moving card's instructions were repeated on every arrow key. Focus visibility and focus return are now tested (`a11y.spec.ts`).

## Next task (exact)

None required. Optional work, from the open issues below; none blocks anything.

## Open issues

- A 10k-block note misses both performance targets (D59); only a paged or different editor would fix it.
- Search: the palette always shows the top 8, with no score cut-off (D58).
- Screen readers (A11Y.md, Known gaps): only NVDA in Chromium was checked; a read-only note's text isn't announced as read only; dialogs are announced twice on opening.
- The editor keeps y-prosemirror's undo with Yjs's defaults; the two Yjs issues could in principle reach it (D53). Not seen.
- Fractional keys grow about one digit per 15 cards at the same column end; no re-keying yet (D49).
- `npm audit` (build tools only): override terser 5.51.3 and cross-spawn 7.1.0 under the 14-day rule; check workbox-build with glob 13.0.7.
- Under load the editor can miss where a click put the caret before the next key (seen only while recording the demo, which now checks and retries). Windows: run Vitest from `C:\…` (SETUP.md); on a busy PC use `--maxWorkers=1`. y-indexeddb logs an unhandled rejection when IndexedDB can't open (D25). A click within about 300 ms of a route change is lost to the view transition (D51).

## Last verified (2026-12-10)

`npm run check` (#33). `npm run test:nvda` on the live site: every checklist item heard (`bench/results/nvda-2026-12-10.json`). `a11y.spec.ts` focus test passed. `npm run demo:record` passed. `npm run test:production` 2 of 2 (2026-12-09). Fly `/health` OK.

## Jagrat must do or decide

- Nothing required.
- Optional: rotate the Neon password (it was pasted in chat), then `fly secrets set DATABASE_URL=… -a knitpad-sync`. Yjs `clear` bug upstream: Jagrat's call.
