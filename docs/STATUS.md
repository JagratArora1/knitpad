# Status

**Current milestone:** M6 (on-device semantic search), in progress: box 1 of 6 done on `m6/spike` (D56). M5 ✅.
**Live:** https://knitpad.jagratarora.com, deployed by CI after every green push to `main`. Still local-only (no sync server until M8), so accounts, sharing and server versions aren't live there; boards and local versions are.
**Workflow (D41, D47, D53, D56):** a branch and pull request per planned group of tasks; codewarden reviews each PR; merged by fast-forward when CI is green.

## Last session (2026-12-08): M5 finished, M6 box 1

- **M5 (D53 to D55, PRs #15 to #17):** per-user undo, versions on the server or in IndexedDB, a History dialog with restore as one undo step. Acceptance in `e2e/tests/history.spec.ts`.
- **M6's PRs (D56):** `m6/spike` (box 1), `m6/index` (boxes 2 and 3), `m6/search` (boxes 4 to 6).
- **M6 box 1 (D56):** `onnxruntime-web` + `@huggingface/tokenizers` instead of transformers.js (which drags in 301 MB of `onnxruntime-node` with a CUDA download). Model snowflake-arctic-embed-xs (Apache-2.0), int8, on WebAssembly; WebGPU measured and slower except for long batches on this laptop's GPU (`bench/results/embedding-spike-local-2026-12-08.json`). Model files fetched at build time from a pinned commit, SHA-256 checked, served from our origin; CSP gains `'wasm-unsafe-eval'`. The worker is in `apps/web/src/features/search/`; only the test hook uses it so far.

## Next task (exact)

1. Merge `m6/spike` once CI and codewarden pass (fast-forward, D41). Watch the preview deploy: the build now carries 23.7 MB of model and 43.6 MB of WebAssembly.
2. `m6/index`, PLAN M6 box 2: chunk notes by block (board cards too?), content-hash each chunk, debounce re-embedding, re-embed only changed chunks; then box 3, the IndexedDB vector store and top-k with a 10k-chunk benchmark.

## Open issues

- The editor keeps y-prosemirror's undo with Yjs's defaults; the two Yjs issues could in principle reach it (D53). Not seen.
- Yjs's `clear` bug isn't reported upstream (a public post: Jagrat's call).
- Real Resend mail unexercised (the default is the outbox). Google sign-in works locally; production needs its redirect URI (M8).
- Fractional keys grow about one digit per 15 cards at the same column end; no re-keying yet (D49).
- `npm audit` (build tools only): override terser 5.51.3 and cross-spawn 7.1.0 under the 14-day rule; check workbox-build with glob 13.0.7.
- Windows: run Vitest from `C:\…`, not `c:\…` (SETUP.md). y-indexeddb logs an unhandled rejection when IndexedDB can't open (D25). The Dockerfile is untested (M8).
- A click within about 300 ms of a route change is lost to the view transition (D51, ARCHITECTURE).
- Search model load times were measured over localhost; network transfer time isn't measured (D56).
- PLAN M8's portfolio path (`C:\Users\hp\Downloads\Jagrat_Portfolio`) doesn't exist on this PC; find the repo before M8.

## Last verified (2026-12-08)

`m5/history` (PR #17): CI green. On `m6/spike`: `npm run check`, the search e2e spec, and `npm run bench:embedding` (Edge 158, 5 runs per configuration).

## Jagrat must do or decide

- Nothing blocking. Optional: whether to report the Yjs `clear` bug upstream; whether search should also try WebGPU on machines with a strong GPU (D56 chose WebAssembly from this laptop's numbers).
- Before M8: put the sync host under jagratarora.com (same-site cookie, D48); set a production `JWT_SECRET`, its Google redirect URI, and `MAIL_TRANSPORT=resend`.
