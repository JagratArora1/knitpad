# Plan

The roadmap from scaffold to a deployed, measured, documented product. Each task is sized for one
session (1–3 hours). Work top to bottom inside the current milestone. A milestone is done when every
box is ticked **and** every acceptance criterion passes in `npm run check:all`.

Dependencies for a milestone are installed when that milestone starts, under the 14-day rule in
CLAUDE.md (`npm install --before=<today minus 14 days> ...`), and recorded in DECISIONS.md.

## M0. Setup ✅

**Goal:** a monorepo any session can build on, with every check green locally and in CI.

- [x] npm workspaces: `apps/web`, `apps/sync`, `packages/shared`, `e2e`; exact versions; lockfile
- [x] Strict TypeScript 6 base config; ESLint 10 flat config (typed rules, react-hooks, jsx-a11y-x); Prettier
- [x] Web: React 19, Vite 8, Tailwind 4, TanStack Router (code-based), vite-plugin-pwa manifest and service worker
- [x] M1–M2 dependencies installed: TipTap 3 + collaboration and caret, yjs, y-indexeddb, y-protocols, Hocuspocus server, provider and database extension, jose, zod, pino
- [x] Shared package: doc naming, permission model, Y.Doc field names, with tests
- [x] Sync server stub: zod config, pino logger, Hocuspocus with `GET /health` and JSON 404, graceful shutdown, tests
- [x] Smoke tests: Yjs convergence (text, board card move, delivery order), app shell render, Playwright shell + manifest + sync health
- [x] CI workflow (`.github/workflows/ci.yml`) running the full check and the e2e smoke test; green on GitHub Actions
- [x] Docs: README, CLAUDE.md, PLAN, ARCHITECTURE, DECISIONS, STATUS; `.env.example`; MIT license

**Acceptance:** `npm run check:all` passes from a fresh clone (verified 2026-11-23, see STATUS.md).

## M1. Local-only editor, IndexedDB persistence, offline PWA ✅

**Goal:** a single user can create notes, edit rich text, close the browser, go offline, and find
everything still there. No server involved.

Install at start: `@vite-pwa/assets-generator` (dev).

- [x] `LocalStore` module (`apps/web/src/lib/local-store/`): `openDoc(name)` returns `{ doc, whenSynced, destroy }` using y-indexeddb; reference-counted so two views of one doc share a Y.Doc. Tests with `fake-indexeddb`: write, destroy, reopen, same state.
- [x] Id generator in `packages/shared` (URL-safe, matches `isValidId`, uses `crypto.getRandomValues`) with tests; workspace index doc (`WORKSPACE_FIELDS.docs`): create, rename, soft-delete note entries; tests.
- [x] `useYDoc(name)` hook: suspense-free loading state, StrictMode-safe (double mount does not open two IndexedDB connections), cleans up on unmount; tests.
- [x] Routes `/w/$workspaceId` and `/w/$workspaceId/n/$docId`; a default local workspace is created on first visit; sidebar lists notes, "New note" button, keyboard reachable.
- [x] Note editor: TipTap StarterKit (`undoRedo: false`) + Collaboration (`field: NOTE_FIELDS.content`) + Placeholder; title stored in `meta`; formatting toolbar with `aria-pressed` buttons; component tests.
- [x] PWA polish: generate 192/512/maskable PNG icons; in-app "new version available" prompt via `virtual:pwa-register/react`; online/offline indicator (`useSyncExternalStore` over `online`/`offline` events).
- [x] Storage durability: `navigator.storage.persist()` after first edit; if IndexedDB fails to open, fall back to in-memory docs with a visible warning; test the fallback.
- [x] E2E: create a note, type, reload, content persists; `context.setOffline(true)`, reload, app shell and note still load (service worker + IndexedDB); service worker controls the page after first load.

**Acceptance:**

- E2E proves persistence across reload and across an offline reload.
- Unit tests cover LocalStore reopen, workspace index operations and the in-memory fallback.
- `npm run check:all` passes; no new axe-detectable issues on the editor route (quick check with Playwright, full audit is M7).

## Design pass (between M1 and M2; D28) ✅

**Goal:** the app looks and moves like a polished product, and later milestones inherit its system.

Install at start: `@fontsource-variable/geist` and `@fontsource-variable/fraunces` (5.3.0).

- [x] Design tokens in `styles.css` (`@theme`): canvas, surface, ink, muted, line, accent colours for light and dark; radii; shadows; `--ease-out`; durations. Geist and Fraunces wired in. Editor typography, selection and caret colours on the tokens.
- [x] Motion: View Transitions for route changes (router `defaultViewTransition`; a named note-panel transition), `@starting-style` entry for new sidebar items and toasts, hover and press states, all disabled under reduced motion.
- [x] Screens: header bar with the logo mark and a status pill; start page with a headline, an animated knit-line mark and an honest feature list (working now vs coming); workspace with a surface sidebar and a centred writing canvas; floating toolbar; illustrated empty state; restyled toasts and the storage warning.
- [x] Review: desktop and 375 px screenshots in light and dark; unit and e2e tests and the axe check still pass.

## M2. Sync server, live collaboration, presence and cursors ✅

**Goal:** two browsers editing the same note see each other's changes and cursors live; the server
persists documents and only accepts authenticated connections.

Install at start: nothing new expected (verify `@hocuspocus/*` 4.8.0 still current enough; upgrade under the 14-day rule if a fix matters).

- [x] `DocumentStore` interface with two implementations (D30): SQLite on `node:sqlite` (WAL mode, `documents` table) for development and tests, and Postgres for production (Neon); wired via `@hocuspocus/extension-database`. Tests: store/fetch round trip; restart server, state survives; the Postgres tests run only when `DATABASE_URL` is set.
- [x] JWT verification in `onAuthenticate` (jose, HS256, `alg` pinned, `exp` required); parse doc name with `parseDocName`; deny unknown workspaces; set `connectionConfig.readOnly` for viewers. Make `JWT_SECRET` required. Tests: valid, expired, bad signature, malformed doc name, viewer write is not applied.
- [x] Dev-only token issuance: `POST /dev/token` enabled only when `DEV_AUTH=true` and `NODE_ENV !== 'production'` (server refuses to start otherwise); add `DEV_AUTH` to `.env.example`; tests.
- [x] Origin allow-list on upgrade (`ALLOWED_ORIGINS`) and `websocketOptions.maxPayload`; tests for rejected origin.
- [x] Sync client: one shared `HocuspocusProviderWebsocket`, one `HocuspocusProvider` per open doc, attached after IndexedDB `whenSynced`; async token getter; connection status in the UI. `VITE_SYNC_URL` unset means local-only.
- [x] Presence: local identity (random name and color, stored in `localStorage` until M4 accounts); `CollaborationCaret` with name labels; avatar stack of users in the doc with accessible names.
- [x] Integration test (Vitest, Node 24 global WebSocket): two providers against a real server on port 0 converge; awareness state reaches the other side.
- [x] E2E: two browser contexts on one note see each other's typing and caret labels.
- [x] Baseline latency script (`bench/sync-latency.ts`): edit on client A to observed on client B over localhost, N=1000, write p50/p95 JSON to `bench/results/` with machine info. No numbers in docs until this runs.

**Acceptance:**

- Two-context e2e passes; server restart test passes; auth tests pass (including viewer read-only enforced server-side).
- `bench/results/sync-latency-local-*.json` exists with real measurements.

## M3. Offline edits, reconnect, convergence and property tests ✅

**Goal:** prove convergence under partitions, not just claim it.

Install at start: `fast-check`.

- [x] Sync status: "Offline, N changes not synced" / "All changes synced" from provider events (verify the 4.x provider API for unsynced changes); tests.
- [x] Property tests (Vitest + fast-check) on raw Yjs: 2–4 replicas, random ops (text insert/delete, map set/delete, array insert/delete), random partitions and delivery orders including duplicates. Invariants: identical JSON after full exchange; re-applying updates is a no-op. Seeds printed on failure; `FC_RUNS` env controls runs (CI 200).
- [x] Property tests on the editor layer: headless TipTap editors (jsdom) on separate Y.Docs apply random commands (insert, delete ranges, toggle marks, split/join blocks), exchange updates, assert identical `editor.getJSON()`.
- [x] Test hook: in non-production builds expose `window.__knitpad` (doc JSON, state-vector hash) for Playwright; excluded from the production bundle (assert in a test).
- [x] Playwright convergence suite (`e2e/tests/convergence.spec.ts`): 3 contexts open one note; all go offline; each makes different overlapping edits (start, middle, end, overlapping delete, formatting); reconnect in a random order; assert identical document JSON in all three. Repeat with the server restarted while clients are offline.
- [x] Long-divergence scenario: one client offline through 500+ remote edits, then reconnects; converges; measure reconnect sync time.
- [x] ARCHITECTURE: document what convergence guarantees and what it does not (intent, e.g. concurrent format and delete).

**Acceptance:**

- Property suites run in `npm test` (≥ 200 runs each in CI) and pass.
- `npx playwright test convergence --repeat-each=10` passes with no flakes locally and in CI.

## M4. Workspaces, kanban board, share links, permissions, accounts ✅

**Goal:** multi-document workspaces, a collaborative board, and real accounts with sharing.

Install at start: a fractional-index library (or write one with tests: decide), a drag-and-drop library (decide: see ARCHITECTURE open question 4), and the OAuth/OIDC client for the chosen identity provider (open question 1). Accounts needed no new package: argon2id is built into Node and jose verifies Google's ID tokens (D48). The board uses our own fractional keys and Pragmatic drag and drop with our own keyboard path (D49).

- [x] Accounts with email and password plus "Continue with Google" (D29): pick the auth library or own routes, and the email sender for verification and password reset (DECISIONS entries). Implement sign-up, sign-in, Google OAuth, `/auth/callback`, HttpOnly Secure SameSite=Lax session cookie, `/auth/token` returning a 15-minute connect JWT; `users` table; tests.
- [x] Workspaces server-side: `workspaces` and `memberships` tables; `onAuthenticate` resolves role from membership; "publish this local workspace" flow; tests.
- [x] Board operations in `packages/shared/src/board.ts`: add/rename/delete column, add/edit/delete card, move card (column + fractional position). Unit tests + fast-check property: every card in exactly one column, order is total and identical across replicas.
- [x] Board UI at `/w/$workspaceId/b/$docId`: columns and cards, drag and drop plus a full keyboard path (pick up, move, drop, cancel) with `aria-live` announcements; component tests.
- [x] Share links: create (view/edit, optional expiry), list, revoke; token = 32 random bytes, store SHA-256 only; `/s/$token` redemption issues a scoped JWT; tests for revoked, expired and view-only.
- [x] Permission UX: read-only editor and board for viewers (and server still enforces); share dialog accessible (focus trap, labelled).
- [x] "Sign out and clear local data on this device" with confirmation.
- [x] E2E: owner creates edit and view links; guest via view link cannot change the note (UI and server); guest via edit link edits live; board card moved concurrently by two contexts ends in one column. (`e2e/tests/sharing.spec.ts`, D51.)

**Acceptance:** all tests above pass; a share link can be revoked and stops working on next connect.

## M5. Version history, snapshots, undo

**Goal:** per-user undo, named and automatic versions, safe restore.

Install at start: nothing new expected. Pull requests (D53): `m5/undo` (box 1), `m5/versions` (boxes 2 to 4), `m5/history` (box 5 and the acceptance test).

- [x] Per-user undo/redo: confirm TipTap Collaboration's Yjs undo only reverts the local user's changes (test with two docs); board `Y.UndoManager` with a local-origin `trackedOrigins`; keyboard shortcuts and toolbar buttons. (D53: the board's manager overrides two Yjs defaults that lost cards in the property test.)
- [x] Decide snapshot strategy (ARCHITECTURE open question 2) and record it. (D54: full copies with retention.)
- [x] Server `versions` table; automatic snapshot after activity (e.g. every 10 minutes of edits, and on last disconnect); named versions on request; retention policy; tests.
- [x] Local-only workspaces keep versions in IndexedDB with the same API.
- [x] History panel: list versions, read-only preview in a non-collaborative editor, restore as a forward edit with confirmation; restore is undoable; tests (restore content equals snapshot; restore syncs to another client). (D55; boards too.)

**Acceptance:** restoring a version on one client updates all connected clients, and undo reverts the restore. ✅ `e2e/tests/history.spec.ts`, for a note and a board.

## M6. On-device semantic search (WebGPU)

**Goal:** search notes by meaning with no note text leaving the device.

Install at start: `@huggingface/transformers` (4.x). (D56: `onnxruntime-web` and `@huggingface/tokenizers` instead, the two browser parts transformers.js is built on.) Pull requests (D56): `m6/spike` (box 1), `m6/index` (boxes 2 and 3), `m6/search` (boxes 4 to 6 and the acceptance).

- [x] Spike in a Web Worker: load a small embedding model with `device: 'webgpu'`, fall back to WASM; record model download size and first-load time (measured). Decide the model (DECISIONS entry with license). (D56: snowflake-arctic-embed-xs, Apache-2.0, int8, on WebAssembly; `bench/results/embedding-spike-*`.)
- [x] Chunking by block; content-hash each chunk; debounce re-embedding; only changed chunks are re-embedded. (D57)
- [x] Vector store in IndexedDB (`Float32Array` per chunk); brute-force cosine top-k in the worker; benchmark at 10k chunks. (D57: one `Float32Array` per note, measured faster; `bench/results/search-top-k-*`.)
- [x] Command palette (Ctrl/Cmd+K) using the ARIA combobox pattern; results jump to the block. (D58)
- [x] Privacy e2e: intercept every request during indexing and search; fail if any request body or URL contains note text; model files cached for offline use. (D58: `e2e/tests/search.spec.ts`.)
- [x] Relevance check on a small labelled fixture set; report recall@5 as measured. (D58: recall@5 1.0 on 28 queries; `bench/results/search-relevance-*`.)

**Acceptance:** search works offline after the model is cached; privacy e2e passes; latency and recall numbers are in `bench/results/`. ✅ (D58: `e2e/tests/search.spec.ts` searches offline after a reload; `bench/results/search-top-k-*` and `search-relevance-*`.)

## M7. Performance and accessibility

**Goal:** published, reproducible numbers and a clean accessibility audit.

Install at start: `@axe-core/playwright`; a bundle-size tool (decide: `size-limit` or `rollup-plugin-visualizer`). Decided: neither, a script (D59).

- [x] 10k-block document generator; measure open-to-editable and keystroke-to-paint (Playwright tracing + `performance.mark`), 5 runs, median and p95.
- [x] Lazy loading: route-level code splitting (editor, board, search worker); providers connect only for open docs; virtualise long lists if the measurements say so.
- [x] Bundle budget: measure, then enforce a budget in CI (fail on regression).
- [x] Sync latency benchmark with N clients (local and, after M8, deployed).
- [x] Rate limit per connection on the sync server (messages/second), with tests.
- [x] axe on every route, dialog and state (editor, board, share, history, search): zero violations, enforced in e2e.
- [x] Manual keyboard and screen-reader pass (NVDA on Windows): checklist in `docs/A11Y.md`; reduced-motion support. Checklist, keyboard tests and reduced motion done (D61); the NVDA pass done 2026-12-10 by NVDA itself, automated with Guidepup (D67), with two fixes it found; focus visibility and focus return now tested too.
- [x] README results table filled from `bench/results/` only.

**Acceptance:** CI runs axe and the bundle budget; the README table cites result files. Met (D59 to D61); M7 closes with box 7's NVDA pass.

## M8. Deploy, blog post, demo video

**Goal:** a live demo, a write-up with measured numbers, and a short video.

The web app's deployment was done early (2026-11-23, D19), so every milestone is live as it lands. The sync
server, wiring the two together, and the rest of this milestone remain.

- [x] Deploy the web app as a static SPA on Vercel Hobby (project `knitpad`, https://knitpad-snowy.vercel.app), deployed by GitHub Actions only after CI passes (pull request → preview, `main` → production, then a smoke check). SPA fallback, service worker cache headers, security headers (CSP, HSTS, `Referrer-Policy`, `Permissions-Policy`, nosniff). Local-only: `VITE_SYNC_URL` unset.
- [x] Turn on CD: Jagrat adds the `VERCEL_TOKEN` repository secret; then check that the next push to `main` deploys and passes the smoke check, and that a pull request gets a preview.
- [x] Build and run `apps/sync/Dockerfile` locally (needs Docker Desktop); fix anything the untested M0 draft got wrong.
- [x] Deploy the sync server: Fly.io (Docker image, volume for SQLite, `/health` check) or Railway, not Vercel (it can't host WebSocket servers). Check current free allowances and costs at the time and record them in DECISIONS. Secrets via the platform, never in the repo.
- [x] Connect the web app to the sync server in production: set `VITE_SYNC_URL=wss://<sync host>` for production in Vercel, add that origin to the CSP `connect-src` in `apps/web/vercel.json`, add the web origin to the server's `ALLOWED_ORIGINS`, then redeploy and check live sync.
- [x] Optional: custom domains for the web app and the sync server; update `PRODUCTION_URL` in `ci.yml`, `ALLOWED_ORIGINS`, the README and STATUS. (Web app done 2026-12-01: https://knitpad.jagratarora.com, Cloudflare CNAME to Vercel, D27; sync server 2026-12-09: https://knitpad-sync.jagratarora.com, D62.)
- [x] Account deletion in the app (D52, D63): a "Delete my account" action behind a confirmation that deletes the user, their sessions, memberships, share links and the workspaces they own; tests. Update `/privacy`: the deletion section, and name the sync server's host.
- [x] Production smoke: run the e2e smoke and convergence specs against the deployed URLs. (D64: `npm run test:production`, passed against the live site 2026-12-09: live sync, offline convergence, account deletion; latency in `bench/results/sync-latency-production-2026-12-09.json`.)
- [x] Demo video script `docs/DEMO-SCRIPT.md` (2–3 minutes): two windows offline, edit, reconnect and merge; live cursors; share link; restore a version; search with the network off. (Recorded 2026-12-10 by `e2e/demo/demo.spec.ts` against the live site, narrated, D65: https://www.jagratarora.com/videos/knitpad-demo.mp4.)
- [x] Blog post in the portfolio repo (`C:\Users\hp\Downloads\Personal\Jagrat_Portfolio\content\blog\knitpad-local-first.md`, front matter `title`, `description`, `date`, `topic`) using only measured numbers.
- [x] Portfolio card: add knitpad to `src/constants/index.js` in the `projects` array with `type: "personal"`; deploy that repo with `npx vercel@latest deploy --prod --yes` from its folder (pushing does not deploy). Ask Jagrat before deploying.
- [x] README: live demo link, results table, screenshots or GIF; status line updated.

**Acceptance:** the live URLs work, the production smoke passes, and the blog post and portfolio card are published.

## Optional integrations (after M8, or when the related project is ready)

- **latchkey:** sign in with Jagrat's OIDC provider (verify tokens via its JWKS with `jose.createRemoteJWKSet`).
- **tracehive:** ship sync server logs and metrics to Jagrat's monitoring project.
- **codewarden:** run Jagrat's PR reviewer on this repo's pull requests.
- **ferrokv:** an experimental `DocumentStore` backed by Jagrat's Rust key-value store.
