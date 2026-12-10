# Status

**Current milestone:** M8 done (2026-12-10): live site and sync, production smoke, write-up, portfolio card, and a narrated demo video. Left, manual and Jagrat's: the NVDA pass (M7 box 7).
**Live:** https://knitpad.jagratarora.com (web, deployed by CI after every green push to `main`); https://knitpad-sync.jagratarora.com (sync server on Fly.io, deployed by hand, D62).
**Repo:** public since 2026-12-10 (D66).
**Workflow (D41, D47, D53, D56, D59):** a branch and pull request per planned group of tasks; codewarden reviews each PR; merged by fast-forward when CI is green.

## Last sessions (2026-12-08 to 10)

- **M7 (#21 to #23, D59 to D61):** large-note and sync fan-out numbers, lazy routes, bundle budgets, a per-socket rate limit; axe in 26 states with zero violations; `docs/A11Y.md`.
- **M8 deploy (#24, D62):** one Fly machine in `iad` with auto-stop, data in Neon. **Account deletion (#25, D63).**
- **Launch (#26 to #29, D64):** `npm run test:production` passed on the live site (p50 356.7 ms, p95 468.5 ms, India to Virginia); bench accounts with `--name`; write-up and portfolio card published.
- **Demo video (#30 and #31, D65):** `e2e/demo/demo.spec.ts` records two browsers against the live site; captions in `e2e/demo/captions.json`, read aloud by a local Piper voice over a generated music bed. Published at https://www.jagratarora.com/videos/knitpad-demo.mp4, embedded in the write-up, linked from the README and the portfolio card. The start page lost its pre-launch "In development" line.
- **Repo public (D66):** gitleaks over all history first (one false positive); CI stays safe for forks.

## Next task (exact)

1. When Jagrat has done the NVDA pass: record the findings in `docs/A11Y.md`, fix any, tick PLAN M7 box 7.
2. Optional, from the open issues below; none blocks the project.

## Open issues

- A 10k-block note misses both performance targets (D59); only a paged or different editor would fix it.
- Search: the palette always shows the top 8, with no score cut-off (D58).
- The editor keeps y-prosemirror's undo with Yjs's defaults; the two Yjs issues could in principle reach it (D53). Not seen.
- Fractional keys grow about one digit per 15 cards at the same column end; no re-keying yet (D49).
- `npm audit` (build tools only): override terser 5.51.3 and cross-spawn 7.1.0 under the 14-day rule; check workbox-build with glob 13.0.7.
- Under load the editor can miss where a click put the caret before the next key (seen only while recording the demo, which now checks and retries). Windows: run Vitest from `C:\…` (SETUP.md). y-indexeddb logs an unhandled rejection when IndexedDB can't open (D25). A click within about 300 ms of a route change is lost to the view transition (D51).

## Last verified (2026-12-10)

`npm run check` (#31). `npm run demo:record` with narration: passed on the live site. `npm run test:production` 2 of 2 (2026-12-09). Fly v4 `/health` OK.

## Jagrat must do or decide

- The NVDA pass: `docs/A11Y.md`, section "Screen reader: NVDA on Windows (manual)".
- Optional: rotate the Neon password (it was pasted in chat), then `fly secrets set DATABASE_URL=… -a knitpad-sync`. Yjs `clear` bug upstream: Jagrat's call.
