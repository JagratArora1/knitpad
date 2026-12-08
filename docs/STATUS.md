# Status

**Current milestone:** M6 (on-device semantic search), in progress: boxes 1 to 3 of 6 done (D56, D57); box 1 merged (#18), boxes 2 and 3 on `m6/index`. M5 ✅.
**Live:** https://knitpad.jagratarora.com, deployed by CI after every green push to `main`. Still local-only (no sync server until M8), so accounts, sharing and server versions aren't live there; boards and local versions are.
**Workflow (D41, D47, D53, D56):** a branch and pull request per planned group of tasks; codewarden reviews each PR; merged by fast-forward when CI is green.

## Last session (2026-12-08): M6 boxes 1 to 3

- **Box 1 (D56, PR #18, merged and deployed):** `onnxruntime-web` + `@huggingface/tokenizers`; snowflake-arctic-embed-xs, int8, on WebAssembly, in a Web Worker; model files fetched at build time (pinned, SHA-256 checked) and served from our origin; CSP gains `'wasm-unsafe-eval'`.
- **Boxes 2 and 3 (D57, `m6/index`):** `features/search/`: `chunks.ts` (title plus each text block), `search-index.ts` (state key and per-chunk text hashes; only changed text is embedded), `search-store.ts` (database `knitpad:search`, one record per note with a `Float32Array` of its vectors), `top-k.ts` (brute force), `note-indexer.ts` (main thread, 1.5 s debounce, forgets deleted notes). The worker answers `index`, `retain` and `search`. Clear-device now deletes every `knitpad:` database.
- **Measured (`npm run bench:search`, 10k chunks, Edge):** search through the worker 70 ms median (93 p95), query embedding included; first search in a new worker 534 ms; scan alone 21 ms. One record per vector was about 18 times slower to read back in a trial run, hence one per note (D57).

## Next task (exact)

1. Merge `m6/index` once CI and codewarden pass (fast-forward, D41).
2. `m6/search`, PLAN M6 box 4: a Ctrl/Cmd+K palette using the ARIA combobox pattern; results jump to the block (chunk `index` = text block number). Wire the indexer into the app: start the worker and `indexAll` when the palette is first opened, and on later visits once search has been used (a `knitpad:` localStorage flag); call `noteChanged` from the note page. Then box 5 (privacy e2e, offline model cache with Workbox) and box 6 (recall@5 on a labelled fixture).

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

`m6/spike` (PR #18): CI green, deployed to production with smoke checks. On `m6/index`: `npm run check`, the search e2e spec (2 tests), `npm run bench:search` (Edge 158, 5 runs).

## Jagrat must do or decide

- Nothing blocking. Optional: whether to report the Yjs `clear` bug upstream; whether search should also try WebGPU on machines with a strong GPU (D56 chose WebAssembly from this laptop's numbers).
- Before M8: put the sync host under jagratarora.com (same-site cookie, D48); set a production `JWT_SECRET`, its Google redirect URI, and `MAIL_TRANSPORT=resend`.
