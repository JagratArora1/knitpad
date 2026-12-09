# Status

**Current milestone:** M8. Web and sync are live and verified by Jagrat; account deletion is merged (#25, D63) and deployed (sync v2). The production smoke and demo script are on `m8/launch` (D64). M7: everything but the NVDA pass.
**Live:** https://knitpad.jagratarora.com (web, deployed by CI after every green push to `main`); https://knitpad-sync.jagratarora.com (sync server on Fly.io, deployed by hand, D62).
**Workflow (D41, D47, D53, D56, D59):** a branch and pull request per planned group of tasks; codewarden reviews each PR; merged by fast-forward when CI is green.

## Last sessions (2026-12-08/09): M7 (#21 to #23), M8 deploy (#24), account deletion (#25), launch

- **M7 (#21 to #23, D59 to D61):** large-note and sync fan-out numbers, lazy routes, bundle budgets, a per-socket rate limit; axe in 26 states with zero violations; `docs/A11Y.md`.
- **M8 deploy (#24, D62):** the Dockerfile ran unchanged. One Fly machine in `iad` with auto-stop, data in Neon, secrets imported from stdin. DNS, the certificate, the Google redirect and Resend are done; Jagrat checked live sync.
- **Account deletion (D63):**
  - `POST /auth/delete-account` needs the address typed again. It deletes the user and owned workspaces with their documents and versions (`DocumentStore.deleteWorkspace`).
  - It closes their connections (`ACCESS_ENDED_REASON`) and waits until the documents unload, so nothing writes rows back.
  - The account menu has "Delete account…", with an option to clear the browser. `/privacy` names Fly.io and describes deletion.
  - PLAN M8 boxes 5 to 7 ticked; README live lines updated. Sync server redeployed (Fly v2).
- **Launch (`m8/launch`, D64):** `npm run test:production`, the account-free part passing on the live site; `bench-account.ts` (a confirmed throwaway account, printed once, no email); `docs/DEMO-SCRIPT.md`; README screenshot.

## Next task (exact)

1. Merge `m8/launch`, deploy the sync server (it carries `bench-account.ts`).
2. With Jagrat's OK to create a throwaway account in production: `fly ssh console -a knitpad-sync -C "node apps/sync/src/bench-account.ts"`, then `KNITPAD_BENCH_EMAIL=… KNITPAD_BENCH_PASSWORD=… npm run test:production`. Put the latency file's p95 in the README row and the blog post; tick PLAN M8 box 8.
3. Blog post and portfolio card: drafted on the portfolio repo's `knitpad` branch, not pushed (the repo is public). Push and deploy only with Jagrat's go-ahead.

## Open issues

- A 10k-block note misses both performance targets (D59); only a paged or different editor would fix it.
- Search: the palette always shows the top 8, with no score cut-off (D58).
- The editor keeps y-prosemirror's undo with Yjs's defaults; the two Yjs issues could in principle reach it (D53). Not seen.
- Fractional keys grow about one digit per 15 cards at the same column end; no re-keying yet (D49).
- `npm audit` (build tools only): override terser 5.51.3 and cross-spawn 7.1.0 under the 14-day rule; check workbox-build with glob 13.0.7.
- Windows: run Vitest from `C:\…`, not `c:\…` (SETUP.md). A VS Code extension writes `.github/modernize/` (git-ignored; now also ignored by Prettier and ESLint). y-indexeddb logs an unhandled rejection when IndexedDB can't open (D25). A click within about 300 ms of a route change is lost to the view transition (D51).

## Last verified (2026-12-09)

`npm run check` and `npm run test:e2e` (#25). `npm run test:production` (account-free part) and `scripts/smoke-web.sh` against the live site. Fly v2 `/health` OK.

## Jagrat must do or decide

- M7 box 7: the NVDA pass (`docs/A11Y.md`). Record the demo video from `docs/DEMO-SCRIPT.md` once it exists.
- Approve: a throwaway account in production for the smoke run (or sign one up yourself); pushing and deploying the portfolio (blog post and card).
- Optional: rotate the Neon password (it was pasted in chat), then `fly secrets set DATABASE_URL=… -a knitpad-sync`. Yjs `clear` bug upstream: Jagrat's call.
