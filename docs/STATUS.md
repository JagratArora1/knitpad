# Status

**Current milestone:** M7 (performance and accessibility), not started. M6 ✅ once `m6/search` merges (D56 to D58); M5 ✅.
**Live:** https://knitpad.jagratarora.com, deployed by CI after every green push to `main`. Still local-only (no sync server until M8), so accounts, sharing and server versions aren't live there; boards, local versions and (after this merge) search are.
**Workflow (D41, D47, D53, D56):** a branch and pull request per planned group of tasks; codewarden reviews each PR; merged by fast-forward when CI is green.

## Last session (2026-12-08): M6, all of it

- **Box 1 (D56, #18):** `onnxruntime-web` + `@huggingface/tokenizers`; snowflake-arctic-embed-xs, int8, on WebAssembly, in a Web Worker; model files fetched at build time (pinned, SHA-256 checked), served from our origin; CSP gains `'wasm-unsafe-eval'`.
- **Boxes 2 and 3 (D57, #19):** chunks per text block; only changed text is embedded; IndexedDB `knitpad:search`, one record per note; brute-force top-k. 10k chunks: 70 ms median per search, query embedding included.
- **Boxes 4 to 6 (D58, `m6/search`):** Ctrl/Cmd+K palette (`search-palette.tsx`, ARIA combobox in a `<dialog>`); search starts when the palette first opens, then by itself on later visits; results open the note at the block (`?block=N`, `editor/block-jump.ts`). The service worker caches the model and WebAssembly on first use. `e2e/tests/search.spec.ts` covers search, the jump, offline search and privacy. Relevance fixture: recall@5 1.0 on 28 queries (`npm run bench:relevance`).

## Next task (exact)

1. Merge `m6/search` once CI and codewarden pass (fast-forward, D41). Check the production deploy's smoke test.
2. M7, PLAN box 1: `@axe-core/playwright` 4.14.0 is already in e2e; choose the bundle-size tool (DECISIONS entry); then the 10k-block document generator and open-to-editable and keystroke-to-paint measurements (5 runs, median and p95). Plan M7's pull requests first, as for M4 to M6.

## Open issues

- The main JS chunk is 1.08 MB (minified, before gzip); M7's lazy-loading box should split the editor, board and search.
- Search: the palette always shows the top 8, with no score cut-off (D58); `indexAll` opens each note through the local store, which also attaches it to sync for a moment when a sync server is set (M7's "providers connect only for open docs" should give the indexer a sync-free open).
- The editor keeps y-prosemirror's undo with Yjs's defaults; the two Yjs issues could in principle reach it (D53). Not seen.
- Yjs's `clear` bug isn't reported upstream (a public post: Jagrat's call).
- Real Resend mail unexercised (the default is the outbox). Google sign-in works locally; production needs its redirect URI (M8). Search model load times were measured over localhost only (D56).
- Fractional keys grow about one digit per 15 cards at the same column end; no re-keying yet (D49).
- `npm audit` (build tools only): override terser 5.51.3 and cross-spawn 7.1.0 under the 14-day rule; check workbox-build with glob 13.0.7.
- Windows: run Vitest from `C:\…`, not `c:\…` (SETUP.md). y-indexeddb logs an unhandled rejection when IndexedDB can't open (D25). The Dockerfile is untested (M8).
- A click within about 300 ms of a route change is lost to the view transition (D51, ARCHITECTURE); during it the old note's title field is still on the page (search.spec waits for the new one). `notes.spec`'s keyboard test failed once locally under load (first Tab missed the skip link), then passed twice.
- PLAN M8's portfolio path (`C:\Users\hp\Downloads\Jagrat_Portfolio`) doesn't exist on this PC; find the repo before M8.

## Last verified (2026-12-08)

#18 and #19: CI green, deployed to production. On `m6/search`: `npm run check`; `npm run check:all` (19 of 21 e2e passed, the 2 failures fixed or flaky, then passed twice on rerun); `npm run bench:relevance` (Edge 158).

## Jagrat must do or decide

- Nothing blocking. Optional: whether to report the Yjs `clear` bug upstream; whether search should also try WebGPU on machines with a strong GPU (D56 chose WebAssembly from this laptop's numbers).
- M7 needs an NVDA screen-reader pass by a person (PLAN M7 box 7).
- Before M8: put the sync host under jagratarora.com (same-site cookie, D48); set a production `JWT_SECRET`, its Google redirect URI, and `MAIL_TRANSPORT=resend`.
