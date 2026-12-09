# Status

**Current milestone:** M8. The sync server is live on Fly.io (`knitpad-sync`, D62); the web switch-over on `m8/deploy` waits for Jagrat's DNS records. M7: everything but the NVDA pass (#21 to #23, D59 to D61).
**Live:** https://knitpad.jagratarora.com (web, deployed by CI after every green push to `main`, still local-only until `m8/deploy` merges); https://knitpad-sync.fly.dev (sync server; `knitpad-sync.jagratarora.com` once DNS is in).
**Workflow (D41, D47, D53, D56, D59):** a branch and pull request per planned group of tasks; codewarden reviews each PR; merged by fast-forward when CI is green.

## Last sessions (2026-12-08/09): M7 (#21 to #23), M8 sync deploy

- **M7 boxes 1 to 3 (#21, D59):** a 10k-block note opens in 2.56 s and paints a keystroke in 134.7 ms p95 (both targets missed; 1k within both). Lazy note and board routes; initial JS 180.7 of 200 kB, budgets enforced by `check-bundle.mjs`.
- **Boxes 4 and 5 (#22, D60):** `bench:sync-fanout`, p95 5.1 ms (2 clients) to 88.9 ms (50 all editing). A per-socket token bucket (100/s, burst 300); over it the socket closes with 4429 and the client resyncs.
- **Boxes 6 and 8 (#23, D61):** axe in 26 states, light and dark, zero violations; account button label fixed; `docs/A11Y.md`; README results table.
- **M8 (D62):** the M0 Dockerfile built and ran unchanged. `fly.toml` has one machine in `iad` with auto-stop, and data in Neon. Secrets were imported from stdin. https://knitpad-sync.fly.dev/health is OK and the logs show Postgres, Resend and Google on. The certificate for `knitpad-sync.jagratarora.com` is requested. Vercel production has `VITE_SYNC_URL` set; the CSP is updated on `m8/deploy`.

## Next task (exact)

1. Once Jagrat's A and AAAA records exist: check that `fly certs check knitpad-sync.jagratarora.com -a knitpad-sync` reports the certificate issued, then `curl https://knitpad-sync.jagratarora.com/health`.
2. Merge `m8/deploy` (CI green, codewarden). In production, sign up, publish, open on a second device, and check it syncs. Then tick PLAN M8 boxes 4 and 5.
3. Then account deletion (D52), production smoke, demo script, README.

## Open issues

- A 10k-block note misses both performance targets (D59); only a paged or different editor would fix it.
- Search: the palette always shows the top 8, with no score cut-off (D58).
- The editor keeps y-prosemirror's undo with Yjs's defaults; the two Yjs issues could in principle reach it (D53). Not seen.
- Real Resend mail unexercised until production sign-up works. Search model load times were measured over localhost only (D56).
- Fractional keys grow about one digit per 15 cards at the same column end; no re-keying yet (D49).
- `npm audit` (build tools only): override terser 5.51.3 and cross-spawn 7.1.0 under the 14-day rule; check workbox-build with glob 13.0.7.
- Windows: run Vitest from `C:\…`, not `c:\…` (SETUP.md). y-indexeddb logs an unhandled rejection when IndexedDB can't open (D25). A click within about 300 ms of a route change is lost to the view transition (D51).
- The portfolio repo is `C:\Users\hp\Downloads\Personal\Jagrat_Portfolio` (PLAN M8 names an older path).

## Last verified (2026-12-09)

#21 to #23 merged and deployed. Sync image: local `docker run` in production mode and the Fly deploy, `/health` OK on both.

## Jagrat must do or decide

- Cloudflare DNS: A `knitpad-sync` → 66.241.125.28 and AAAA `knitpad-sync` → 2a09:8280:1::246:e44f:0, both DNS only (grey cloud).
- Fly billing: add a card (https://fly.io/dashboard/personal/billing). Without one, the machine stops 5 minutes after each start and the $1 credit ends within 7 days.
- Google Cloud: add `https://knitpad-sync.jagratarora.com/auth/google/callback` as a redirect URI. Resend: confirm `mail.jagratarora.com` is verified.
- Optional: rotate the Neon password (it was pasted in chat), then `fly secrets set DATABASE_URL=… -a knitpad-sync`. Yjs `clear` bug upstream: Jagrat's call. M7 box 7: the NVDA pass (`docs/A11Y.md`).
