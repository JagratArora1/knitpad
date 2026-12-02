# Status

**Current milestone:** M3 (offline edits, reconnect, convergence and property tests). M0, M1 (D20–D27), the design pass (D28) and M2 (D30–D38) are complete.
**Live:** https://knitpad.jagratarora.com, deployed by CI after every green push to `main`.
**Workflow (from 2026-12-02, D41):** a branch and pull request per task; codewarden reviews each PR; merged by fast-forward when CI is green.

## This session (2026-12-02)

- M3 started: `fast-check` 4.10.2 (D40). Sync status (D39): "All changes synced", "Syncing…" (after 800 ms)
  or "Offline, N changes not synced"; screen readers hear it without the count; unit and e2e tests.
- codewarden reviews each PR (D41); Vercel blocks noreply-author commits, so merges fast-forward `main`.
- Property tests on raw Yjs (D42): random edits, partitions, reordering, duplicates; identical JSON, nothing
  pending, re-applying is a no-op. `FC_RUNS` (CI 200); `FC_SEED`/`FC_PATH` replay a failure.
- Editor property tests (D43) found a real bug: TipTap's select-all-and-delete reset fired on a remote change
  and turned headings into paragraphs; fixed with `KeepRemoteBlocks`, with a regression test.
- Test hook `window.__knitpad` (D44): only in builds with `KNITPAD_TEST_HOOK=1` (Playwright's); `check:bundle`
  and the deploy smoke check assert production bundles don't have it.

## Next task (exact)

M3, fifth box: `e2e/tests/convergence.spec.ts`: 3 contexts on one note go offline, make overlapping edits
(start, middle, end, overlapping delete, formatting), reconnect in a random order, and end with identical
JSON (via `readNote`); repeat with the sync server restarted while they are offline.

## Open issues

- `npm audit` (advisories of 2026-12-01), dev and build tools only: cross-spawn 7.0.6 (critical, Windows),
  terser 5.51.2, glob 11.1.0, minimatch. Override when fixes clear the 14-day rule: terser 5.51.3 on 2026-12-04,
  cross-spawn 7.1.0 on 2026-12-12; glob 13.0.7 needs a check that workbox-build works with it.
- y-indexeddb logs an unhandled rejection when IndexedDB can't open (D25). `apps/sync/Dockerfile` is untested
  (M8). Source maps are public. Windows: Playwright's teardown prints a harmless error.

## Last verified (2026-12-02)

- `npm run check:all` locally before each M3 PR; CI and codewarden green on PRs #1 to #3.

## Jagrat must do or decide

- In M4: add the Google redirect URI and publish the OAuth app. Before M8: choose sync hosting (US East,
  near Neon; no disk needed, D30) and a production `JWT_SECRET`.
