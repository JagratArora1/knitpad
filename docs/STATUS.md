# Status

**Current milestone:** M3 (offline edits, reconnect, convergence and property tests). M0, M1 (D20–D27), the design pass (D28) and M2 (D30–D38) are complete.
**Live:** https://knitpad.jagratarora.com, deployed by CI after every green push to `main`.
**Workflow (from 2026-12-02, D41):** a branch and pull request per task; codewarden reviews each PR; merged by fast-forward when CI is green.

## This session (2026-12-02)

- `fast-check` 4.10.2 (D40). Sync status (D39): "All changes synced", "Syncing…" or "Offline, N changes not
  synced". codewarden reviews each PR (D41); merges fast-forward `main` (Vercel blocks noreply authors).
- Property tests on raw Yjs (D42): random edits, partitions, reordering, duplicates; identical JSON, nothing
  pending, re-applying is a no-op. `FC_RUNS` (CI 200); `FC_SEED`/`FC_PATH` replay a failure.
- Editor property tests (D43) found a real bug: TipTap's select-all-and-delete reset fired on a remote change
  and turned headings into paragraphs; fixed with `KeepRemoteBlocks`, with a regression test.
- Test hook `window.__knitpad` (D44), in Playwright's builds only; `check:bundle` and the smoke check guard it.
- Convergence e2e (D45): 3 people offline, overlapping edits, random reconnect order, plus a killed and
  restarted server; 20/20 locally and on CI. The app now reconnects at once on the `online` event.
- Long divergence (D46): a client offline through 600 remote edits converges; `npm run bench:reconnect`:
  2,000 missed edits caught up in p50 108 ms, p95 218 ms (localhost, busy machine).

## Next task (exact)

M3, last box: the ARCHITECTURE convergence section (written; next PR). Then stop until Jagrat says continue.

## Open issues

- `npm audit` (advisories of 2026-12-01), dev and build tools only: cross-spawn 7.0.6 (critical, Windows),
  terser 5.51.2, glob 11.1.0, minimatch. Override when fixes clear the 14-day rule: terser 5.51.3 on 2026-12-04,
  cross-spawn 7.1.0 on 2026-12-12; glob 13.0.7 needs a check that workbox-build works with it.
- y-indexeddb logs an unhandled rejection when IndexedDB can't open (D25). `apps/sync/Dockerfile` is untested
  (M8). Source maps are public. Windows: Playwright's teardown prints a harmless error.

## Last verified (2026-12-02)

- `npm run check:all` locally before each M3 PR; CI and codewarden green on PRs #1 to #5.

## Jagrat must do or decide

- In M4: add the Google redirect URI and publish the OAuth app. Before M8: choose sync hosting (US East,
  near Neon; no disk needed, D30) and a production `JWT_SECRET`.
