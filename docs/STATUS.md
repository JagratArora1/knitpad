# Status

**Current milestone:** M8 acceptance met (2026-12-09): live site and sync, production smoke passed, write-up and portfolio card published. Left, both manual and Jagrat's: the NVDA pass (M7 box 7) and the demo video.
**Live:** https://knitpad.jagratarora.com (web, deployed by CI after every green push to `main`); https://knitpad-sync.jagratarora.com (sync server on Fly.io, deployed by hand, D62).
**Workflow (D41, D47, D53, D56, D59):** a branch and pull request per planned group of tasks; codewarden reviews each PR; merged by fast-forward when CI is green.

## Last sessions (2026-12-08/09): M7 (#21 to #23), M8 deploy (#24), account deletion (#25), launch

- **M7 (#21 to #23, D59 to D61):** large-note and sync fan-out numbers, lazy routes, bundle budgets, a per-socket rate limit; axe in 26 states with zero violations; `docs/A11Y.md`.
- **M8 deploy (#24, D62):** the Dockerfile ran unchanged. One Fly machine in `iad` with auto-stop, data in Neon, secrets imported from stdin. DNS, the certificate, the Google redirect and Resend are done; Jagrat checked live sync.
- **Account deletion (#25, D63):** `POST /auth/delete-account` (address typed again) deletes the user, owned workspaces, documents and versions after closing their connections and waiting for the documents to unload. "Delete account…" in the account menu; `/privacy` names Fly.io.
- **Published (2026-12-09):** https://www.jagratarora.com/blog/knitpad-local-first and the portfolio card (portfolio `main` d5dbc4c, deployed to Vercel); README final.
- **Launch (#26, D64):** `npm run test:production`; `bench-account.ts` (a confirmed throwaway account, printed once, no email); `docs/DEMO-SCRIPT.md`; README screenshot.
- **Production smoke (#27):** passed on the live site with a bench account (Jagrat's OK): live sync, offline convergence, deletion. Deployed latency p50 356.7 ms, p95 468.5 ms (PC in India, server in Virginia).

## Next task (exact)

1. When Jagrat has done the NVDA pass: record the findings in `docs/A11Y.md`, fix any, tick PLAN M7 box 7.
2. When the demo video is uploaded: link it in the README (top, under Live) and in the blog post (portfolio repo `content/blog/knitpad-local-first.md`, then `npx --yes --before=2026-11-09 vercel@65.12.1 deploy --prod --yes` there).
3. Optional, from the open issues below; none blocks the project.

## Open issues

- A 10k-block note misses both performance targets (D59); only a paged or different editor would fix it.
- Search: the palette always shows the top 8, with no score cut-off (D58).
- The editor keeps y-prosemirror's undo with Yjs's defaults; the two Yjs issues could in principle reach it (D53). Not seen.
- Fractional keys grow about one digit per 15 cards at the same column end; no re-keying yet (D49).
- `npm audit` (build tools only): override terser 5.51.3 and cross-spawn 7.1.0 under the 14-day rule; check workbox-build with glob 13.0.7.
- Windows: run Vitest from `C:\…`, not `c:\…` (SETUP.md). A VS Code extension writes `.github/modernize/` (git-ignored; now also ignored by Prettier and ESLint). y-indexeddb logs an unhandled rejection when IndexedDB can't open (D25). A click within about 300 ms of a route change is lost to the view transition (D51).

## Last verified (2026-12-09)

`npm run check` (#26). `npm run test:production` with a bench account: 2 of 2 passed on the live site. `scripts/smoke-web.sh` OK. Fly v3 `/health` OK.

## Jagrat must do or decide

- The NVDA pass: `docs/A11Y.md`, section "Screen reader: NVDA on Windows (manual)".
- The demo video: `docs/DEMO-SCRIPT.md`; then send me the link.
- Optional: rotate the Neon password (it was pasted in chat), then `fly secrets set DATABASE_URL=… -a knitpad-sync`. Yjs `clear` bug upstream: Jagrat's call.
