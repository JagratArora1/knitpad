# Status

**Current milestone:** M4 ✅ on branch `m4/acceptance` (every PLAN box ticked); its last PR (acceptance, D51) is open, not merged. Next: M5 (version history, snapshots, undo).
**Live:** https://knitpad.jagratarora.com, deployed by CI after every green push to `main`. Still local-only (no sync server until M8), so accounts and sharing aren't live there; boards are.
**Workflow (D41, D47):** a branch and pull request per planned group of tasks; codewarden reviews each PR; merged by fast-forward when CI is green.

## Last session (2026-12-07): M4 finished

- **#11 sharing (D50)** merged (codewarden: no findings); `main` deployed.
- Postgres contract suite on Neon with migration 2: 28 of 28 (14 per database); nothing left in `public`, no test schemas left.
- **M4 acceptance (D51)**, open as a PR from `m4/acceptance`: `e2e/tests/sharing.spec.ts`. It covers view and edit links; a viewer refused by the server as well as the UI (the server's "not applied" read off the WebSocket; mutation-checked); live edits through an edit link; a revoked link ends access at once and won't open again; a card two people move offline ends in one column. README, ARCHITECTURE and PLAN updated.
- Fixed: on Windows, a web build from `c:\…` bundled Yjs twice and broke "New note"; Vite's `root` is now the folder's native real path (D51).
- Local Playwright runs now use 2 workers (4 starved this PC); CI keeps its default (D51).

## Next task (exact)

1. Check the `m4/acceptance` PR (`gh pr view m4/acceptance`, `gh pr checks`, then the codewarden check run's summary). Fix real findings on the branch. Once green, merge by fast-forward (`git fetch origin && git push origin m4/acceptance:main`, then `git fetch origin main:main`) and delete the branch.
2. Start **M5**: read PLAN M5, ARCHITECTURE "Restore a version" and open question 2. Propose how to group M5's five boxes into PRs (as D47 did for M4) and record it. Then box 1, per-user undo: TipTap's Yjs undo checked with two docs, a board `Y.UndoManager` tracking the local origin, shortcuts and toolbar buttons.

## Open issues

- "Continue with Google" untested against Google itself; real Resend mail unexercised (the default is the outbox).
- Fractional keys grow about one digit per 15 cards at the same column end; no re-keying yet (D49).
- `npm audit` (build tools only): override terser 5.51.3 and cross-spawn 7.1.0 under the 14-day rule; check workbox-build with glob 13.0.7.
- Windows: run Vitest from `C:\…`, not `c:\…` (it loads twice; SETUP.md); Vite builds no longer care (D51). y-indexeddb logs an unhandled rejection when IndexedDB can't open (D25). The Dockerfile is untested (M8).
- A click within about 300 ms of a route change is lost to the view transition (D51, ARCHITECTURE).

## Last verified (2026-12-07)

On `m4/acceptance`: `npm run check` (298 unit tests, build, bundle check) and the e2e suite, 16 of 16 with 2 local workers (4 workers starved this PC; D51). The sharing spec three times over from a `c:\…` working directory: 6 of 6. Neon contract suite: 28 of 28.

## Jagrat must do or decide

- Google: the local redirect URI is added (2026-12-04); publish the OAuth app or add test users.
- Before M8: put the sync host under jagratarora.com (same-site cookie, D48); set a production `JWT_SECRET`, its Google redirect URI, and `MAIL_TRANSPORT=resend`.
- M5's PR grouping (step 2 above), when proposed.
