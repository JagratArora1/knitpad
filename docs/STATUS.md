# Status

**Current milestone:** M7 (performance and accessibility): boxes 1 to 3 on `m7/perf` (D59). M6 ✅ (D56 to D58), deployed.
**Live:** https://knitpad.jagratarora.com, deployed by CI after every green push to `main`. Still local-only (no sync server until M8), so accounts, sharing and server versions aren't live there; boards, local versions and search are.
**Workflow (D41, D47, D53, D56, D59):** a branch and pull request per planned group of tasks; codewarden reviews each PR; merged by fast-forward when CI is green.

## Last session (2026-12-08): M6 merged, M7 boxes 1 to 3

- **M6:** #18, #19, #20 merged and deployed (search palette, jump to the block, offline model, privacy e2e, recall@5 1.0).
- **M7 box 1:** `bench:large-note` (test hook `seedLargeNote`): 10k blocks open in 2.56 s median and paint a keystroke in 134.7 ms p95, so both targets are missed; 1k blocks are within both. Containment CSS was tried and reverted; ProseMirror can't be virtualised (D59).
- **Box 2:** note and board routes load lazily (`lazyRouteComponent`); the note's version preview has its own file. The local store syncs a doc only when an open asks; the indexer opens with `{ sync: false }`. Tests that render the app preload both routes (`test/lazy-routes.ts`).
- **Box 3:** `scripts/check-bundle.mjs` enforces gzip budgets in `npm run check` (initial JS 180.7 of 200 kB; editor 146.9 of 160; board 18.7 of 22; worker 14.7 of 18). `--save` writes `bench/results/bundle-size-*.json`. No new dependency.

## Next task (exact)

1. Merge `m7/perf` once CI and codewarden pass (fast-forward, D41); check the deploy's smoke test.
2. `m7/sync`, PLAN M7 box 4: an N-client sync latency benchmark (local; deployed after M8), then box 5: a per-connection message rate limit on the sync server, with tests.
3. `m7/a11y`: boxes 6 to 8 (axe on every route, dialog and state; `docs/A11Y.md`; README results table) and the acceptance.

## Open issues

- A 10k-block note misses both performance targets (D59); only a paged or different editor would fix it.
- Search: the palette always shows the top 8, with no score cut-off (D58).
- The editor keeps y-prosemirror's undo with Yjs's defaults; the two Yjs issues could in principle reach it (D53). Not seen.
- Yjs's `clear` bug isn't reported upstream (a public post: Jagrat's call).
- Real Resend mail unexercised (the default is the outbox). Google sign-in works locally; production needs its redirect URI (M8). Search model load times were measured over localhost only (D56).
- Fractional keys grow about one digit per 15 cards at the same column end; no re-keying yet (D49).
- `npm audit` (build tools only): override terser 5.51.3 and cross-spawn 7.1.0 under the 14-day rule; check workbox-build with glob 13.0.7.
- Windows: run Vitest from `C:\…`, not `c:\…` (SETUP.md). y-indexeddb logs an unhandled rejection when IndexedDB can't open (D25). The Dockerfile is untested (M8).
- A click within about 300 ms of a route change is lost to the view transition (D51). `notes.spec`'s keyboard test failed once locally under load, then passed twice.
- PLAN M8's portfolio path (`C:\Users\hp\Downloads\Jagrat_Portfolio`) doesn't exist on this PC; find the repo before M8.

## Last verified (2026-12-08)

#20 (`m6/search`): CI green, deployed. On `m7/perf`: `npm run check`; `npm run bench:large-note` (Edge 158).

## Jagrat must do or decide

- Nothing blocking. Optional: whether to report the Yjs `clear` bug upstream.
- M7 box 7 needs an NVDA screen-reader pass by a person (checklist comes in `m7/a11y`).
- Before M8: put the sync host under jagratarora.com (same-site cookie, D48); set a production `JWT_SECRET`, its Google redirect URI, and `MAIL_TRANSPORT=resend`.
