# Status

**Current milestone:** M7: all boxes but 7's NVDA pass (Jagrat) done. #21 (D59) and #22 (D60) merged; boxes 6 and 8 on `m7/a11y` (D61). M6 ✅.
**Live:** https://knitpad.jagratarora.com, deployed by CI after every green push to `main`. Still local-only (no sync server until M8), so accounts, sharing and server versions aren't live there; boards, local versions and search are.
**Workflow (D41, D47, D53, D56, D59):** a branch and pull request per planned group of tasks; codewarden reviews each PR; merged by fast-forward when CI is green.

## Last session (2026-12-08): M6 merged (#18 to #20), M7 boxes 1 to 8 except the NVDA pass

- **M7 box 1:** `bench:large-note` (test hook `seedLargeNote`): 10k blocks open in 2.56 s median and paint a keystroke in 134.7 ms p95, so both targets are missed; 1k blocks are within both. Containment CSS was tried and reverted; ProseMirror can't be virtualised (D59).
- **Box 2:** note and board routes load lazily (`lazyRouteComponent`); the note's version preview has its own file. The local store syncs a doc only when an open asks; the indexer opens with `{ sync: false }`. Tests that render the app preload both routes (`test/lazy-routes.ts`).
- **Box 3:** `scripts/check-bundle.mjs` enforces gzip budgets in `npm run check` (initial JS 180.7 of 200 kB; editor 146.9 of 160; board 18.7 of 22; worker 14.7 of 18). `--save` writes `bench/results/bundle-size-*.json`. No new dependency.
- **Boxes 4 and 5 (#22, D60):** `bench:sync-fanout`: 2 to 50 clients on one doc, localhost; p95 5.1 ms (2 clients) to 88.9 ms (50 all editing at once), one Node thread. A token bucket per WebSocket (100/s, burst 300, `SYNC_MESSAGES_PER_SECOND`, `SYNC_MESSAGE_BURST`); over it the socket closes with 4429 and the client resyncs, losing nothing (`socket-rate-limit.test.ts`). Fixed `notes.spec`'s keyboard-test race (Tab before the app rendered).
- **Boxes 6 to 8 (`m7/a11y`):** `a11y.spec.ts`: axe in 26 states, light and dark, zero violations; fixed the account button's label-in-name; reduced-motion test; `docs/A11Y.md` (NVDA checklist for Jagrat); README results table complete.

## Next task (exact)

1. Merge `m7/a11y` once CI and codewarden pass (fast-forward, D41).
2. M8 (needs Jagrat first: Docker Desktop, a Fly.io or Railway account, DNS, secrets): plan its pull requests, then PLAN M8 box 1 onward. Find the portfolio repo's path on this PC.

## Open issues

- A 10k-block note misses both performance targets (D59); only a paged or different editor would fix it.
- Search: the palette always shows the top 8, with no score cut-off (D58).
- The editor keeps y-prosemirror's undo with Yjs's defaults; the two Yjs issues could in principle reach it (D53). Not seen.
- Yjs's `clear` bug isn't reported upstream (a public post: Jagrat's call).
- Real Resend mail unexercised (the default is the outbox). Google sign-in works locally; production needs its redirect URI (M8). Search model load times were measured over localhost only (D56).
- Fractional keys grow about one digit per 15 cards at the same column end; no re-keying yet (D49).
- `npm audit` (build tools only): override terser 5.51.3 and cross-spawn 7.1.0 under the 14-day rule; check workbox-build with glob 13.0.7.
- Windows: run Vitest from `C:\…`, not `c:\…` (SETUP.md). y-indexeddb logs an unhandled rejection when IndexedDB can't open (D25). The Dockerfile is untested (M8). A click within about 300 ms of a route change is lost to the view transition (D51).
- PLAN M8's portfolio path (`C:\Users\hp\Downloads\Jagrat_Portfolio`) doesn't exist on this PC; find the repo before M8.

## Last verified (2026-12-08)

#21 and #22: CI green, codewarden no findings, merged, deployed. On `m7/a11y`: `npm run check`; `a11y.spec.ts` 6 of 6.

## Jagrat must do or decide

- Nothing blocking. Optional: whether to report the Yjs `clear` bug upstream.
- M7 box 7: the NVDA pass, following `docs/A11Y.md` (about 30 minutes on the live site); tick the items with the date.
- Before M8: put the sync host under jagratarora.com (same-site cookie, D48); set a production `JWT_SECRET`, its Google redirect URI, and `MAIL_TRANSPORT=resend`.
