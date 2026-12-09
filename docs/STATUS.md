# Status

**Current milestone:** M8. Web and sync are live and verified by Jagrat (2026-12-09); account deletion is on `m8/account` (D63). M7: everything but the NVDA pass.
**Live:** https://knitpad.jagratarora.com (web, deployed by CI after every green push to `main`); https://knitpad-sync.jagratarora.com (sync server on Fly.io, deployed by hand, D62).
**Workflow (D41, D47, D53, D56, D59):** a branch and pull request per planned group of tasks; codewarden reviews each PR; merged by fast-forward when CI is green.

## Last sessions (2026-12-08/09): M7 (#21 to #23), M8 deploy (#24), account deletion

- **M7 (#21 to #23, D59 to D61):** large-note and sync fan-out numbers, lazy routes, bundle budgets, a per-socket rate limit; axe in 26 states with zero violations; `docs/A11Y.md`.
- **M8 deploy (#24, D62):** the Dockerfile ran unchanged. One Fly machine in `iad` with auto-stop, data in Neon, secrets imported from stdin. DNS, the certificate, the Google redirect and Resend are done; Jagrat checked live sync.
- **Account deletion (D63):**
  - `POST /auth/delete-account` needs the address typed again. It deletes the user and owned workspaces with their documents and versions (`DocumentStore.deleteWorkspace`).
  - It closes their connections (`ACCESS_ENDED_REASON`) and waits until the documents unload, so nothing writes rows back.
  - The account menu has "Delete account…", with an option to clear the browser. `/privacy` names Fly.io and describes deletion.
  - PLAN M8 boxes 5 to 7 ticked; README live lines updated.

## Next task (exact)

1. Merge `m8/account` (CI, codewarden), then redeploy the sync server: `fly deploy --local-only --ha=false`, `curl https://knitpad-sync.jagratarora.com/health`.
2. Production smoke (PLAN M8): `scripts/smoke-web.sh` plus the Playwright smoke spec against the deployed URLs. The convergence specs need dev grants, which production refuses: run them with a bench account, or record why not.
3. `docs/DEMO-SCRIPT.md`, the blog post and the portfolio card (ask Jagrat before deploying the portfolio), then the final README.

## Open issues

- A 10k-block note misses both performance targets (D59); only a paged or different editor would fix it.
- Search: the palette always shows the top 8, with no score cut-off (D58).
- The editor keeps y-prosemirror's undo with Yjs's defaults; the two Yjs issues could in principle reach it (D53). Not seen.
- Fractional keys grow about one digit per 15 cards at the same column end; no re-keying yet (D49).
- `npm audit` (build tools only): override terser 5.51.3 and cross-spawn 7.1.0 under the 14-day rule; check workbox-build with glob 13.0.7.
- Windows: run Vitest from `C:\…`, not `c:\…` (SETUP.md). A VS Code extension writes `.github/modernize/` (git-ignored; now also ignored by Prettier and ESLint). y-indexeddb logs an unhandled rejection when IndexedDB can't open (D25). A click within about 300 ms of a route change is lost to the view transition (D51).

## Last verified (2026-12-09)

`npm run check` and `npm run test:e2e` on `m8/account`. Production: sign-up, publish and two-device sync, checked by Jagrat.

## Jagrat must do or decide

- M7 box 7: the NVDA pass (`docs/A11Y.md`). Record the demo video from `docs/DEMO-SCRIPT.md` once it exists.
- Approve deploying the portfolio site once the blog post and card are ready.
- Optional: rotate the Neon password (it was pasted in chat), then `fly secrets set DATABASE_URL=… -a knitpad-sync`. Yjs `clear` bug upstream: Jagrat's call.
