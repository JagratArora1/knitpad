# Status

**Current milestone:** M4 ✅ (all four PRs merged, last #12, D51). Next: M5 (version history, snapshots, undo). The privacy page (D52) is live (#13).
**Live:** https://knitpad.jagratarora.com, deployed by CI after every green push to `main`. Still local-only (no sync server until M8), so accounts and sharing aren't live there; boards are.
**Workflow (D41, D47):** a branch and pull request per planned group of tasks; codewarden reviews each PR; merged by fast-forward when CI is green.

## Last session (2026-12-07): M4 finished, privacy page

- **#11 sharing (D50)** and **#12 M4 acceptance (D51)** merged; codewarden found nothing in either. #12: `e2e/tests/sharing.spec.ts` (the server's refusal of a viewer's change read off the WebSocket, mutation-checked); a Windows fix so a build from `c:\…` bundles one Yjs; local Playwright runs use 2 workers.
- Postgres contract suite on Neon with migration 2: 28 of 28; nothing left behind.
- **Google OAuth:** Jagrat signed in with Google end to end locally (the first real Google sign-in; it worked), added the privacy link, and published the app: it is In production (2026-12-07).
- **#13 privacy page (D52)** at https://knitpad.jagratarora.com/privacy, linked from a new footer; account deletion on request until an M8 delete button.

## Next task (exact)

1. Start **M5**: read PLAN M5, ARCHITECTURE "Restore a version" and open question 2. Propose how to group M5's five boxes into PRs (as D47 did) and record it. Then box 1, per-user undo.

## Open issues

- Real Resend mail unexercised (the default is the outbox). Google sign-in works locally (2026-12-07); production needs its redirect URI (M8).
- Fractional keys grow about one digit per 15 cards at the same column end; no re-keying yet (D49).
- `npm audit` (build tools only): override terser 5.51.3 and cross-spawn 7.1.0 under the 14-day rule; check workbox-build with glob 13.0.7.
- Windows: run Vitest from `C:\…`, not `c:\…` (it loads twice; SETUP.md); Vite builds no longer care (D51). y-indexeddb logs an unhandled rejection when IndexedDB can't open (D25). The Dockerfile is untested (M8).
- A click within about 300 ms of a route change is lost to the view transition (D51, ARCHITECTURE).
- PLAN M8's portfolio path (`C:\Users\hp\Downloads\Jagrat_Portfolio`) doesn't exist on this PC; find the repo before M8.

## Last verified (2026-12-07)

On `m8/privacy-page`: `npm run check` and the e2e suite (2 local workers). The root `.env` now sets `VITE_SYNC_URL=ws://localhost:1234` (accounts locally).

## Jagrat must do or decide

- Before M8: put the sync host under jagratarora.com (same-site cookie, D48); set a production `JWT_SECRET`, its Google redirect URI, and `MAIL_TRANSPORT=resend`.
- M5's PR grouping, when proposed.
