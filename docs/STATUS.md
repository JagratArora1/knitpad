# Status

**Current milestone:** M3 (offline edits, reconnect, convergence and property tests). M0, M1 (D20–D27), the design pass (D28) and M2 (D30–D38) are complete.
**Live:** https://knitpad.jagratarora.com, deployed by CI after every green push to `main`.
**Workflow (from 2026-12-02, D41):** a branch and pull request per task; codewarden reviews each PR; merged by fast-forward when CI is green.

## This session (2026-12-02)

- M3 started: `fast-check` 4.10.2 installed (D40).
- Sync status (D39): "All changes synced", "Syncing…" (after 800 ms unacknowledged) or "Offline, N changes
  not synced" from the providers' unsynced-change counts; screen readers hear it without the count. Unit
  tests plus `e2e/tests/sync-status.spec.ts` (offline in Chromium, back online, a second person gets the edits).
- codewarden reviews knitpad's PRs (D41); PR #1 had no findings. Vercel blocked its preview (noreply author
  on GitHub's merge commit), so previews build the PR head and merges fast-forward `main`.
- Property tests on raw Yjs (D42): 2–4 replicas, random text/map/array edits, partitions, reordering and
  duplicates; identical JSON with nothing pending, and re-applying updates changes nothing. `FC_RUNS`
  (CI 200), `FC_SEED`/`FC_PATH` replay a failure.

## Next task (exact)

M3, third box: property tests on the editor layer (headless TipTap editors on separate Y.Docs, random
commands, identical `editor.getJSON()`). Written locally with a fix for the bug it found (D43); next PR.

## Open issues

- `npm audit` (advisories of 2026-12-01), dev and build tools only: cross-spawn 7.0.6 (critical, Windows
  batch-file injection; eslint, workbox's glob), terser 5.51.2 (source-map leak; vite, workbox), glob 11.1.0
  and minimatch (workbox, jsx-a11y-x). Fixed versions clear the 14-day rule on 2026-12-04 (terser 5.51.3) and
  2026-12-12 (cross-spawn 7.1.0): add overrides then; glob 13.0.7 needs a check that workbox-build works.
- y-indexeddb logs an unhandled rejection when IndexedDB can't open (D25). `apps/sync/Dockerfile` is untested
  (M8). Source maps are public. Windows: Playwright's teardown prints a harmless error.

## Last verified (2026-12-02)

- `npm run check:all` locally before each M3 PR; CI green on PR #1 and its production deploy from `main`.

## Jagrat must do or decide

- In M4: add the Google redirect URI and publish the OAuth app. Before M8: choose sync hosting (US East,
  near Neon; no disk needed, D30) and a production `JWT_SECRET`.
