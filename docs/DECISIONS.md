# Decisions

An ADR-lite log. Each entry: date, decision, alternatives considered, and why.
Add an entry for every design or stack choice. Never delete an entry: if a decision
changes, add a new entry that supersedes the old one and link back to it.

Versions were picked on 2026-11-23 under the supply-chain rule (only releases published
on or before 2026-11-09, see CLAUDE.md).

---

## D1. npm workspaces monorepo

- **Date:** 2026-11-23
- **Decision:** One repo with npm workspaces: `apps/web`, `apps/sync`, `packages/shared`, `e2e`.
  Exact versions (`save-exact=true` in `.npmrc`), one root `package-lock.json`.
- **Alternatives:** pnpm workspaces (stricter `node_modules`, faster), Turborepo/Nx on top, separate repos.
- **Why:** pnpm is not installed on the dev machine and npm 12 workspaces cover what we need.
  Four packages do not need a task runner; root scripts fan out with `--workspaces`.
  Revisit if CI time grows past ~5 minutes.

## D2. TypeScript 6.0.3, not 7.0

- **Date:** 2026-11-23
- **Decision:** `typescript@6.0.3` for `tsc` and for typed linting. Strict settings in
  `tsconfig.base.json`, including `noUncheckedIndexedAccess`, `erasableSyntaxOnly` and
  `verbatimModuleSyntax`.
- **Alternatives:** `typescript@7.0.2` (the Go-native compiler, much faster).
- **Why:** `typescript-eslint@8.72.1` declares `typescript >=4.8.4 <6.1.0` as its peer range, so
  typed lint rules need TS 6. Running two compilers would let the editor and the linter disagree.
  Revisit when typescript-eslint supports TS 7.

## D3. Sync server: Hocuspocus 4 on Node 24

- **Date:** 2026-11-23
- **Decision:** `@hocuspocus/server@4.8.0` in `apps/sync`, a long-lived Node process. Clients use
  `@hocuspocus/provider@4.8.0`.
- **Alternatives:**
  - Cloudflare Durable Objects (one object per document, e.g. with y-partyserver): scales
    per document and hibernates idle sockets, but ties the core of the project to one vendor and
    its local emulator, and the auth/persistence code would be Workers-specific.
  - `y-websocket` server: minimal, but auth, persistence hooks, debounced stores and
    multiplexing would all be hand-written.
  - Hosted (Liveblocks, y-sweet, Tiptap Cloud): fast to start, but the project exists to show the
    sync layer, so outsourcing it defeats the purpose.
- **Why:** Hocuspocus gives the Yjs sync and awareness protocol, hooks for auth
  (`onAuthenticate`, read-only connections via `connectionConfig.readOnly`), debounced
  persistence (`onStoreDocument`) and one WebSocket for many documents, while leaving every
  policy decision in our code. It runs the same on a laptop, in CI and on Fly.io or Railway.
  Vercel cannot host a WebSocket server, so the sync server is deployed separately from the web app.

## D4. Persistence: SQLite through the built-in `node:sqlite`

- **Date:** 2026-11-23
- **Decision:** Store document state in SQLite using Node 24's built-in `node:sqlite`
  (`DatabaseSync`), wired through `@hocuspocus/extension-database` (`fetch`/`store`). Implemented in M2.
- **Alternatives:** `@hocuspocus/extension-sqlite` (uses the native `sqlite3` addon), `better-sqlite3`
  (native addon), Postgres (needs Docker locally and a paid or limited host).
- **Why:** No native addon means no C/C++ toolchain on Windows and no prebuilt-binary drift in CI or
  Docker. One file on a volume is enough for a single sync instance. The store sits behind a small
  `DocumentStore` interface so Postgres can replace it if we ever run more than one instance.
  `node:sqlite` was verified to load and round-trip a BLOB on Node 24.22.1; its stability level
  in the Node 24 docs should be re-checked when M2 starts (verify when implementing).

## D5. Run the sync server's TypeScript directly with Node type stripping

- **Date:** 2026-11-23
- **Decision:** `node src/index.ts` in dev, tests and production. No `tsc` emit, no bundler, no `tsx`.
- **Alternatives:** `tsc` build to `dist/`, `tsx`, bundling with tsdown/esbuild.
- **Why:** Node 24 strips types natively. It was verified on Node 24.22.1 that this also works for
  `@knitpad/shared`, because npm links the workspace and Node resolves the symlink to a path outside
  `node_modules`. Constraints this puts on code: only erasable syntax (no `enum`, no parameter
  properties, no namespaces; enforced by `erasableSyntaxOnly`) and explicit `.ts` extensions on
  relative imports (enforced by `NodeNext` resolution).

## D6. Router: TanStack Router, code-based routes

- **Date:** 2026-11-23
- **Decision:** `@tanstack/react-router@1.170.46` with a code-based route tree in `apps/web/src/router.tsx`.
- **Alternatives:** React Router 8 (fine, but less type-safe for params and search); TanStack Router
  with file-based routing (needs a generated `routeTree.gen.ts` before typecheck, and the vite plugin).
- **Why:** Fully typed params and search params, with loaders that can wait for IndexedDB. The app has
  about five routes, so code-based routing is short and avoids a generated file in CI. Switch to
  file-based routing if the route count passes ~15.

## D7. Editor: TipTap 3 with the Yjs collaboration extensions

- **Date:** 2026-11-23
- **Decision:** `@tiptap/react`, `@tiptap/starter-kit`, `@tiptap/extension-collaboration`,
  `@tiptap/extension-collaboration-caret` and `@tiptap/y-tiptap`, all 3.33.0 (y-tiptap 3.2.0).
- **Alternatives:** Lexical with its Yjs binding; BlockNote (built on TipTap, more opinionated);
  raw ProseMirror with `y-prosemirror`.
- **Why:** ProseMirror's schema-driven model is the most proven base for collaborative rich text, and
  TipTap's Collaboration extension binds a `Y.XmlFragment` and includes a Yjs undo plugin
  (`yUndoOptions`) meant to revert only the local user's changes (an M5 test must confirm this).
  TipTap 3 replaced the cursor extension with `collaboration-caret`; `@tiptap/extension-collaboration-cursor`
  belongs to TipTap 2 (its stray 3.0.0 release is marked deprecated) and must not be installed.
  StarterKit's own `undoRedo` must be disabled when Collaboration is on (verify when implementing M1).

## D8. Local persistence: y-indexeddb, behind an interface

- **Date:** 2026-11-23
- **Decision:** `y-indexeddb@9.0.12` persists each Y.Doc in IndexedDB. Wrap it in a `LocalStore`
  module so it can be swapped.
- **Alternatives:** A custom IndexedDB update log (with compaction); SQLite WASM on OPFS.
- **Why:** It is the Yjs author's provider and widely used. Its last release was 2023-11-02, which is
  a maintenance risk, but the format is simple (an append log of updates, compacted on load). If it
  breaks with a future Yjs release, a ~150-line replacement using `Y.mergeUpdates` is the fallback.

## D9. Board model: cards in a Y.Map with column id and fractional position

- **Date:** 2026-11-23
- **Decision:** `cards: Y.Map<cardId, Y.Map>` where each card holds `columnId` and a fractional-index
  `position` string; `columns: Y.Map<columnId, Y.Map>` with `position`. Order is computed by
  sorting on `(position, id)`.
- **Alternatives:** One `Y.Array` of card ids per column.
- **Why:** With arrays, a move is delete-plus-insert, so two users moving the same card concurrently
  can duplicate it. With a field write, concurrent moves resolve to a single column (last writer wins
  per field) and the card can never appear twice. The M0 smoke test already exercises this.

## D10. PWA: vite-plugin-pwa with `generateSW` and a prompt to update

- **Date:** 2026-11-23
- **Decision:** `vite-plugin-pwa@2.0.0` (Workbox 7.4), `registerType: 'prompt'`.
- **Alternatives:** Hand-written service worker; `autoUpdate`.
- **Why:** Precaching the app shell is solved by Workbox. `prompt` means a new version never reloads
  the page under someone who is typing; M1 adds the update banner.

## D11. Styling: Tailwind CSS 4 through the Vite plugin

- **Date:** 2026-11-23
- **Decision:** `tailwindcss@4.3.5` with `@tailwindcss/vite`. No component library.
- **Why:** No runtime cost, no config file in v4, and the UI is small enough that accessible primitives
  can be written and tested in-house. Revisit (e.g. React Aria) if dialogs, menus and comboboxes
  start costing more than a session each.

## D12. Testing stack

- **Date:** 2026-11-23
- **Decision:** Vitest 5.1 (one root config with per-package `projects`), jsdom 31 and Testing Library
  for components, Playwright 1.65 for multi-browser end-to-end tests, fast-check (M3) for property tests.
- **Why:** Vitest shares Vite's transform pipeline, so tests see the same code as the build.
  Playwright can drive several isolated browser contexts and toggle each offline
  (`browserContext.setOffline`), which is exactly what convergence tests need.

## D13. Linting: ESLint 10 flat config, with the `jsx-a11y-x` fork

- **Date:** 2026-11-23
- **Decision:** ESLint 10.14 + typescript-eslint 8.72 (`recommendedTypeChecked`), react-hooks 7.1,
  react-refresh 0.5, `eslint-plugin-jsx-a11y-x@0.2.0`, Prettier 3.9 with `eslint-config-prettier`.
- **Alternatives:** `eslint-plugin-jsx-a11y@6.10.2`; staying on ESLint 9; Biome or oxlint.
- **Why:** The original jsx-a11y has not released since 2024-10 and its peer range stops at ESLint 9.
  The `es-tooling` fork supports ESLint 10, has fewer dependencies and is widely downloaded. Static
  a11y linting is a first line only; axe in Playwright (M7) is the real audit.

## D14. Auth on connect: short-lived JWTs verified with `jose`

- **Date:** 2026-11-23
- **Decision:** Clients send a JWT as the Hocuspocus token. The sync server verifies it with
  `jose@6.2.16` (HS256 with `JWT_SECRET` for now). Which identity provider issues user sessions is
  decided at the start of M4 (see the open questions in ARCHITECTURE.md).
- **Why:** Stateless verification on every connect, standard claims (`sub`, `exp`), and a clean path to
  verify tokens from an external OIDC provider (latchkey) with a JWKS later.

## D15. One `.env` at the repo root

- **Date:** 2026-11-23
- **Decision:** Both apps read the root `.env` (`envDir: '../../'` in Vite, `--env-file-if-exists` in Node).
- **Why:** One file to copy from `.env.example`. Vite only exposes `VITE_*` variables to the bundle,
  so server secrets in the same file never reach the browser.

## D16. Structured logging with pino

- **Date:** 2026-11-23
- **Decision:** `pino@10.4.0` in the sync server; `pino-pretty` for local reading only.
- **Why:** JSON logs, cheap, with redaction paths for tokens and cookies.

## D17. Accepted: moderate dev-only advisory in minimatch (GHSA-g3hv-75wg-m249)

- **Date:** 2026-11-23
- **Decision:** Accept for now. `minimatch@10.2.6` is pulled in by ESLint, typescript-eslint and
  jsx-a11y-x (dev only). The fix is in minimatch 11.0.1+, which those packages adopt in releases
  published after the 2026-11-09 cutoff (eslint 10.15.0, typescript-eslint 8.73.0).
- **Why:** It is a denial-of-service via crafted glob patterns, and the only patterns in play are our
  own lint config. Upgrade ESLint and typescript-eslint once those releases are 14 days old.

## D18. Accepted: deprecated `glob@11.1.0` under workbox-build

- **Date:** 2026-11-23
- **Decision:** Accept for now. `workbox-build@7.4.1` (the latest, required by vite-plugin-pwa 2.0) depends
  on `glob ^11.0.1`, and every glob 11.x release is marked deprecated in favour of newer majors.
- **Alternatives:** an `overrides` entry forcing a newer glob major (untested against workbox's API);
  dropping vite-plugin-pwa for a hand-written service worker.
- **Why:** It runs only at build time over our own `dist/` files, never in the browser or on the server.
  The same glob also carries a moderate advisory (GHSA-3g3m-2fjr-6pw4, AbortSignal cancellation bypass),
  which needs attacker-controlled glob calls that do not exist in our build. All 681 locked package
  versions were checked: published on or before 2026-11-09, and this is the only deprecated one.
  `npm audit` reports 13 moderate findings in total, all from this advisory and D17's. Re-check when
  Workbox releases a new version.

## D19. Web app on Vercel, deployed by GitHub Actions after CI; sync server elsewhere

- **Date:** 2026-11-23
- **Decision:** Deploy `apps/web` (the static Vite PWA) to the Vercel Hobby project `knitpad`
  (scope `jagrat-aroras-projects`, root directory `apps/web`, framework Vite, Node 24.x), now rather
  than in M8. Production: <https://knitpad-snowy.vercel.app> (`knitpad.vercel.app` was taken).
  `apps/sync` stays planned for Fly.io or Railway in M8: it is a long-lived WebSocket server with a
  SQLite file on disk, which Vercel's request/response functions can't host.
  - **Who deploys:** only GitHub Actions. The Vercel project is not connected to the Git repo, and
    `apps/web/vercel.json` sets `git.deploymentEnabled: false` as a safety net.
  - **Workflow:** deploy jobs live in `ci.yml` with `needs: [check, e2e, vercel-token]`. A pull request
    gets `deploy-preview` (environment `preview`); a push to `main` gets `deploy-production`
    (environment `production`), which then checks that the alias serves the new bundle and runs
    `scripts/smoke-web.sh`. Each job runs `vercel pull`, `vercel build [--prod]` and
    `vercel deploy --prebuilt [--prod]`, so the upload is built on the runner from the tested commit.
  - **Missing token:** the `vercel-token` job outputs whether the `VERCEL_TOKEN` secret exists; without it
    the deploy jobs are skipped and the run shows a notice, so CI stays green.
  - **Concurrency:** runs on `main` queue instead of cancelling (a production deploy is never cut off
    halfway), and `deploy-production` is in a `vercel-production` group. A newer push to a pull request
    cancels the older run and its preview.
  - **Ids:** `VERCEL_ORG_ID` and `VERCEL_PROJECT_ID` are repository variables (not secret); `.vercel/`
    is gitignored. The CLI is pinned to `vercel@65.12.1` (published 2026-11-06) and installed with
    `--before=2026-11-09`.
  - **Build:** `installCommand` is `cd ../.. && npm ci`, so Vercel and the runner install the whole npm
    workspace from the root lockfile (the web app needs `packages/shared`), exactly like CI.
  - **Serving:** SPA fallback for extension-less paths only (missing files stay 404), immutable caching
    for `/assets/*`, always-revalidate for the service worker, Workbox runtime and manifest, and a
    security-header set (CSP, `Referrer-Policy: no-referrer`, `Permissions-Policy`, nosniff,
    `X-Frame-Options`, COOP, HSTS). Details in ARCHITECTURE.md, Deployment.
  - **Sync:** `VITE_SYNC_URL` is unset on Vercel, so the build is local-only and says so; no env vars
    are set on the Vercel project.
- **Alternatives:**
  - Vercel's Git integration: simplest, but it deploys whether or not CI passed, and alongside Actions
    every commit would deploy twice.
  - A separate `deploy.yml` triggered by `workflow_run`: keeps CI untouched, but runs the workflow file
    from the default branch, needs extra work to find the pull request and its head commit, and shows the
    deploy as a separate run from the checks it depends on. `needs:` in one file is simpler and clearer.
  - Remote builds on Vercel from Actions (`vercel deploy` without `--prebuilt`): fewer steps, but the
    build would run on a different machine from the one CI tested on.
  - Cloudflare Pages (named in the original M8 plan): equally suitable for a static SPA; Vercel was chosen
    because Jagrat asked for every portfolio project to deploy on Vercel.
  - CSP without `'unsafe-inline'` styles: stricter, but TipTap (M1) injects a `<style>` tag and the
    collaboration caret (M2) sets `style` attributes. Inline scripts stay blocked, which is where XSS risk is.
- **Why:** Deploying the scaffold now proves the build, the PWA and the headers on the real host long
  before the M8 rush, and every later milestone is visible live as it lands. Gating on CI keeps a broken
  commit from reaching production.

## D20. ESLint 10.15.0 and typescript-eslint 8.73.0 (follow-up to D17)

- **Date:** 2026-12-01
- **Decision:** Upgrade to `eslint@10.15.0` and `typescript-eslint@8.73.0`, installed with
  `--before=2026-11-17` now that both are 14 days old. They depend on a fixed minimatch (11.x).
- **Still open:** `minimatch@10.2.6` remains under `eslint-plugin-jsx-a11y-x@0.2.0` (its latest) and
  under `glob@11.1.0` from workbox-build (D18), so D17's acceptance stands for those two paths: dev
  and build time only, our own patterns.

## D21. PWA icons generated with `@vite-pwa/assets-generator@2.0.0` (M1)

- **Date:** 2026-12-01
- **Decision:** Add `@vite-pwa/assets-generator@2.0.0` (dev, web), published 2026-09-12 and not
  deprecated, installed with `--before=2026-11-17`. It renders the 192, 512 and maskable PNG icons
  and the Apple touch icon from the SVG logo, so the icons stay in step with one source file.
- **Why:** M1's PWA polish needs PNG icons (several install surfaces ignore SVG icons), and the tool
  is maintained by the vite-plugin-pwa project already in use.

## D22. Local workspaces: the default one, the index doc's name, and route guards (M1)

- **Date:** 2026-12-01
- **Decision:**
  - The first visit to `/` creates this device's default workspace id (`createId()`) and keeps it
    in `localStorage` (`knitpad:default-workspace`); if storage is blocked, the id lasts the session.
    The start page links to it ("Open my notes") rather than redirecting, so `/` stays a real page.
  - A workspace's index doc is `ws/<workspaceId>/workspace/<workspaceId>`: the doc id repeats the
    workspace id, so the name fits the shared naming scheme without a second id to remember.
  - Route params are checked with `isValidId` in `beforeLoad`, which throws TanStack Router's
    `notFound()`. ESLint's `only-throw-error` allows exactly that type (`NotFoundError` from
    `@tanstack/router-core`), not plain objects in general.
  - The app's LocalStore keeps a doc open for 2 s after its last view closes (`CLOSE_DELAY_MS`), so
    StrictMode remounts and quick switches between notes reuse one Y.Doc and IndexedDB connection.
  - The LocalStore reaches components through router context and `LocalStoreProvider`, so tests run
    the real routes on `memoryPersistence`, which is also the in-memory fallback of a later M1 task.

## D23. The note editor: Collaboration's undo, headings 2 and 3, an ARIA toolbar (M1)

- **Date:** 2026-12-01
- **Decision:** StarterKit runs with `undoRedo: false`. Verified in the installed
  `@tiptap/extension-collaboration@3.33.0` (`dist/index.js`, `onCreate`): it warns that it "comes
  with its own history support and is not compatible with @tiptap/extension-undo-redo" when an
  extension named `undoRedo` is present, and it supplies `undo`/`redo` commands and the Mod-Z,
  Mod-Y and Shift-Mod-Z shortcuts through y-prosemirror's Yjs UndoManager (per-user undo is
  tested in M5).
- Headings are limited to levels 2 and 3, because the page's level-1 heading is the note title.
  The title is an input (`meta.title`, last writer wins, stored as typed) mirrored trimmed into the
  workspace index for the sidebar; a visually hidden `h1` names the page.
- The formatting toolbar follows the WAI-ARIA toolbar pattern: one tab stop, arrow keys, Home and
  End move between buttons; toggles use `aria-pressed`; unavailable actions use `aria-disabled`
  (not `disabled`) so arrow keys can still reach them.
- Editor typography is hand-written CSS for `.note-content` rather than a typography plugin, to
  avoid a new dependency for a handful of rules.

## D24. PWA polish: committed PNG icons, an in-app update prompt, an online indicator (M1)

- **Date:** 2026-12-01
- **Decision:**
  - Icons are generated from `public/icon.svg` with `npm run icons -w @knitpad/web`
    (`apps/web/pwa-assets.config.ts`: the 2023 minimal preset, with the logo's dark background for
    the maskable and Apple icons) and committed, so neither CI nor Vercel needs sharp at build time.
    The manifest lists 64, 192 and 512 PNGs, the maskable 512 and the SVG.
  - The app registers the service worker itself with `useRegisterSW` from
    `virtual:pwa-register/react` (`injectRegister: false`), mounted in `main.tsx`. With
    `registerType: 'prompt'`, a waiting version shows "Reload to update" / "Later", so an update
    never reloads mid-edit. `/registerSW.js` no longer exists: `vercel.json` and
    `scripts/smoke-web.sh` drop it, and the smoke script checks two PNG icons instead.
  - The header shows "Online" or "Offline: changes are saved on this device" from
    `useSyncExternalStore` over `online`/`offline` events; M2 adds the sync connection to it.
  - `UpdatePrompt` is a plain component tested directly; only `ServiceWorkerUpdates` touches the
    virtual module, which exists in Vite builds but not in Vitest.

## D25. Storage durability: in-memory fallback, a warning, and `navigator.storage.persist()` (M1)

- **Date:** 2026-12-01
- **Decision:** The app's persistence is `durablePersistence()` (`lib/local-store`), wrapping y-indexeddb:
  - Without IndexedDB at all, docs go straight to `memoryPersistence`. If IndexedDB fails to open,
    or hasn't opened after 10 s, that doc switches to memory. Either way `StorageHealth` reports
    `memory` and the layout shows an alert that notes written now are lost when the tab closes.
  - y-indexeddb's own `whenSynced` never settles when its database can't open (it waits for a
    `synced` event); the adapter chains on its open promise instead, so the failure surfaces. Its
    internal open chain still has no catch, so such a failure also logs an unhandled rejection in
    the browser console; we don't patch the library for that.
  - On the first local edit (not on loading stored state, which uses the persistence's own
    origin), it calls `navigator.storage.persisted()` and, if needed, `persist()`, once per session.
- **Why:** ARCHITECTURE, Failure handling, requires a visible in-memory fallback, and persistent
  storage keeps the browser from evicting notes under storage pressure.

## D26. M1's end-to-end tests, axe ahead of M7, and a smoke-check retry

- **Date:** 2026-12-01
- **Decision:**
  - `e2e/tests/notes.spec.ts` covers M1's acceptance: a note survives a reload; with the service
    worker controlling the page, the app and the note load with the network off and an offline edit
    survives an offline reload; the whole flow works from the keyboard (a new note focuses its
    title, Enter moves to the body, Shift+Tab reaches the toolbar, Tab leaves the editor); and the
    editor route has no WCAG 2 A/AA violations that axe detects.
  - `@axe-core/playwright@4.14.0` (published 2026-10-15, installed with `--before=2026-11-17`) is
    added to `e2e` now rather than at M7, because M1's acceptance asks for an axe quick check. M7
    still owns the full audit.
  - The production smoke check in CI retries twice, 20 s apart: on 2026-12-01 the first automatic
    deploy failed it because, just after the alias moved, the CDN served a page whose script 404'd;
    a minute later every check passed.

## D27. The web app on knitpad.jagratarora.com

- **Date:** 2026-12-01
- **Decision:** At Jagrat's request, the Vercel project `knitpad` also serves
  `knitpad.jagratarora.com`, a Cloudflare CNAME (DNS only) to Vercel, as for Jagrat's other projects.
  CI's `PRODUCTION_URL` (the alias wait and the smoke check) uses it; `knitpad-snowy.vercel.app`
  keeps working. The CSP is same-origin, so nothing else changes until the sync server gets its own
  origin in M8.

## D28. A design system and motion language before M2

- **Date:** 2026-12-01
- **Context:** Jagrat asked that knitpad "stand out with clean aesthetic and cool transitions". The M1
  screens used ad-hoc Tailwind colours and no motion.
- **Decision:** A design pass before M2 (PLAN "Design pass"), with the rules in CLAUDE.md, Design
  and motion. Fonts: `@fontsource-variable/geist@5.3.0` and `@fontsource-variable/fraunces@5.3.0`
  (OFL-1.1, published 2026-07-19, installed with `--before=2026-11-17`); self-hosted, so the CSP
  needs no font origin and offline use keeps the fonts. Transitions use the browser's View
  Transitions API through TanStack Router's `defaultViewTransition` and CSS `@starting-style`, so no
  animation library is added; browsers without them simply skip the animation.
- **Found in review:** TipTap's `focus()` waits for an animation frame, and browsers hold frames
  during a view transition, so typing right after Enter in a new title could land in the title.
  Enter now sets the selection and focuses the ProseMirror view synchronously.
- **Why:** The audience is hiring managers for frontend roles at product companies; polish and
  motion are part of the proof. Native APIs keep the bundle small and the motion easy to disable.

## D29. Accounts: email and password, plus "Continue with Google"

- **Date:** 2026-12-01
- **Decision:** Jagrat chose the sign-in methods for M4: email and password, and a "Continue with
  Google" button. This settles ARCHITECTURE open question 1 (GitHub OAuth and latchkey are no longer
  the plan; latchkey can still be added later as another provider).
- **Consequences:** passwords are stored only as slow hashes (scrypt or argon2id, decided with the
  library), with rate-limited sign-in; email verification and password reset need an email sender;
  Google needs an OAuth client in Jagrat's Google Cloud account, with the production callback URL.
  Local use stays account-free (an account is needed only to sync or share). Details are decided at
  M4 start, in their own entries.

## D30. Production database: Neon Postgres; SQLite stays for development and tests

- **Date:** 2026-12-01
- **Decision:** At Jagrat's request, production stores documents, accounts, workspaces, share links
  and versions in a Neon Postgres project (`knitpad`, free plan: no card, 1 GB storage and 100
  CU-hours a month per project, scale to zero after 5 idle minutes, per Neon's docs on 2026-12-01).
  The sync server talks to storage through a `DocumentStore` interface with two implementations:
  SQLite on `node:sqlite` for development and tests (no network in tests), and Postgres for
  production. Postgres tests run only when `DATABASE_URL` is set.
- **Why:** Jagrat already uses Neon; a managed database means the sync host needs no disk, which
  makes free hosting easier in M8. Hocuspocus keeps open documents in memory and debounces stores,
  so Neon's cold start after idle costs one slower first load, not every edit.
- **Email (for D29):** Cloudflare's free Email Routing only receives mail, and its sending service
  needs the Workers Paid plan to reach arbitrary recipients (third-party reports, 2026-11), so M4
  will use a free transactional sender instead, chosen and verified then.

## D31. The document store: one interface, SQLite and Postgres, `postgres@3.4.9` (M2)

- **Date:** 2026-12-01
- **Decision:** `apps/sync/src/store`: a `DocumentStore` (`fetch`, `store`, `close`) used through
  `@hocuspocus/extension-database`, which loads a document's whole state on first open and stores
  it debounced (2 s, at most 10 s). Implementations:
  - SQLite on `node:sqlite` (WAL, `busy_timeout`, a `STRICT` table; creates the folder) for
    development and tests.
  - Postgres with `postgres@3.4.9` (published 2026-04-05, the version codewarden runs; 4.x is a new
    major and 3.4.10 is under 14 days old). Neon's `channel_binding` URL parameter is removed,
    because postgres.js would send it to the server; prepared statements are off on Neon's
    pooled (`-pooler`) endpoint. The table is created if missing; a migration runner comes with the
    M4 tables.
- `SYNC_STORAGE=sqlite|postgres` chooses explicitly (default sqlite), so the Neon URL in a
  developer's `.env` is never used by a local run. One shared contract suite runs against both;
  the Postgres run needs `TEST_DATABASE_URL`, uses throwaway schemas and drops them, and passed
  against the Neon project on 2026-12-01 (30 s per test: Neon wakes from idle and is in us-east-2).
- `@hocuspocus/provider@4.8.0` (already used by the web app) is a dev dependency of `apps/sync`
  for the restart test, which writes through a real client, restarts the server on the same file,
  and reads the note back with a second client.

## D32. Connect tokens until accounts exist, and server-side read-only for viewers (M2)

- **Date:** 2026-12-01
- **Decision:** `apps/sync/src/auth`: every connection goes through `onAuthenticate`, which parses the
  document name with the shared `parseDocName`, verifies the token with jose (HS256 pinned, so
  `none` and other algorithms fail; `exp`, `iat` and `sub` required; at most 15 minutes from `iat`
  to `exp` and at most 15 minutes old; 5 s clock tolerance), validates the claims with zod, and
  refuses a document outside the token's workspace. Viewers get `connectionConfig.readOnly`, so the
  server drops their updates; a real-server test proves a viewer's edit never reaches the editor or a
  fresh client. `JWT_SECRET` is now required.
- **Claims until M4:** `sub`, optional `name`, `ws` (one workspace id) and `role`. M4 looks members'
  roles up in the database and keeps `ws`/`role` for share-link guests. Refusals are logged with a
  fixed reason code (`missing`, `expired`, `invalid`, `too-long-lived`, `bad-claims`,
  `bad-document-name`, `no-access`), never with the token.

## D33. A development-only token endpoint (M2)

- **Date:** 2026-12-01
- **Decision:** With `DEV_AUTH=true`, the sync server answers `POST /dev/token` with a connect token
  (`{ workspaceId, role = owner, userId?, name? }`, zod-validated, 4 KB body limit) so the web app
  can sync before accounts (M4). It is off by default; `loadConfig` refuses `DEV_AUTH=true` with
  `NODE_ENV=production`, so it can't ship by accident. CORS headers are sent only for
  `ALLOWED_ORIGINS`, so other sites' pages can't read a token from a developer's local server.
  M4 replaces it with `/auth/token` behind a real session.

## D34. Origin check at the WebSocket upgrade, and a message size cap (M2)

- **Date:** 2026-12-01
- **Decision:** `onUpgrade` refuses an upgrade whose `Origin` isn't in `ALLOWED_ORIGINS` with a raw
  `403 Forbidden` and closes the socket, before any WebSocket exists. A request without `Origin` is
  let through: browsers always send it, and the check exists to stop other sites' pages from using
  a visitor's browser; non-browser clients could claim any origin, so the connect token (D32) is
  what guards them. `websocketOptions.maxPayload` comes from `SYNC_MAX_MESSAGE_BYTES` (default
  4 MiB, enough for a long note's first sync); a larger message closes the connection with 1009
  before anything parses it. Both are tested on a real server with raw upgrade requests.

## D35. The web sync client: one socket, a provider per open doc, attached by the LocalStore (M2)

- **Date:** 2026-12-01
- **Decision:** `apps/web/src/lib/sync`: with `VITE_SYNC_URL` set, `createSyncClient` opens one
  `HocuspocusProviderWebsocket` (on first use) and gives each open document its own
  `HocuspocusProvider` on it. The LocalStore's new `attach` option starts sync once per open doc,
  after IndexedDB's `whenSynced` (so the first exchange only sends what the server lacks), and
  stops it when the doc closes; two views of a note never create two providers. Tokens come from
  `/dev/token` (D33) with a stable per-browser user id, cached per workspace until a minute before
  expiry; M4 swaps the getter for the session's `/auth/token`. The header pill shows Synced,
  Connecting…, Reconnecting… or Offline. Unset `VITE_SYNC_URL` keeps the app local-only, which is
  what production runs until the sync server is deployed (M8).
- **Checked live on 2026-12-01:** two Playwright browser contexts against a real sync server: a note
  created and typed in one appeared, with its title (the workspace index syncs too), in the other,
  and a reply typed there came back. The automated two-context e2e is M2's eighth task.

## D36. Presence: a local identity, labelled carets and an avatar stack (M2)

- **Date:** 2026-12-01
- **Decision:** Until accounts (M4), each browser has an identity in `localStorage`
  (`knitpad:identity`): its stable dev user id, a friendly name ("Jade Heron") and one of eight
  palette colours, each at least 4.5:1 against white text. The sync client sets it as the
  awareness `user` field of every provider and exposes each open doc's awareness. The editor adds
  `CollaborationCaret` only while the note syncs, with a custom caret (a bar in the person's colour
  and a name tag built with `textContent`, since names come from other clients); the avatar stack
  lists the other people once each (tabs of one person collapse, malformed states and non-hex
  colours are dropped, names capped at 80) with labelled avatars and a polite live region.
- **Checked live on 2026-12-01:** with two browser sessions on one note, each showed the other's
  avatar and named caret while typing (screenshot reviewed). Awareness is never persisted and never
  trusted for permissions.

## D37. The e2e run syncs, and a two-person spec proves collaboration end to end (M2)

- **Date:** 2026-12-01
- **Decision:** Playwright builds the web app with `VITE_SYNC_URL` pointing at its own sync server,
  which runs with `DEV_AUTH=true`, `ALLOWED_ORIGINS` set to the preview origin and an in-memory
  SQLite store. Every e2e spec therefore runs with sync on (the M1 offline and keyboard specs
  still pass). `collaboration.spec.ts` uses two browser contexts as two people: B opens A's note
  by URL and gets the text and title, B's reply reaches A, and each sees the other's avatar and
  A sees B's named caret. It passed three repeated runs on 2026-12-01.

## D38. Sync latency benchmark method, and M2's first measured numbers

- **Date:** 2026-12-01
- **Decision:** `npm run bench:sync-latency` (`bench/sync-latency.ts`) starts a real sync server on
  port 0 with in-memory SQLite, connects two providers over localhost, and measures 1,000
  sequential round trips: an append on client A until client B's text ends with it (20 warm-up
  edits first). It writes p50, p95, p99, min, max and mean with the machine and library versions
  to `bench/results/sync-latency-local-<date>.json`. Docs may quote only these files.
- **First result (2026-12-01, Intel Core i5-10310U, 8 threads, 16 GiB, Windows 11, Node 24.22.1):**
  p50 1.578 ms, p95 3.162 ms, p99 4.37 ms. This is a localhost floor (no network, one tiny edit at a
  time); deployed numbers with real networks are M7 and M8 work.

## D39. The status pill counts changes the server hasn't acknowledged (M3)

- **Date:** 2026-12-02
- **Context:** M3's first task asks for "Offline, N changes not synced" and "All changes synced".
  Verified in `@hocuspocus/provider` 4.8.0 (`src/HocuspocusProvider.ts`, `MessageReceiver.ts`):
  each provider counts `unsyncedChanges`, adding one per local update it sends and removing one
  per `SyncStatus` acknowledgement from the server; it emits `unsyncedChanges` on every change and
  resets the count to 1 when a (re)connection starts its sync.
- **Decision:** the sync client sums the counts of the open docs' providers into one
  `SyncState { connection, unsynced }` snapshot, rebuilt only when either part changes. The pill:
  - online and connected: "All changes synced", or "Syncing…" once changes have stayed
    unacknowledged for 800 ms (shorter waits don't flicker the pill on every keystroke);
  - offline, connecting or reconnecting with a count: "Offline, 3 changes not synced" (or
    "Reconnecting, …"/"Connecting, …"); with no count, the previous wording.
  - Screen readers hear the state without the count (an `sr-only` span in the live region; the
    visible text is `aria-hidden`), so typing offline isn't announced at every keystroke.
- **Limits:** a change is one Yjs update (usually one keystroke), not one edit a person would
  count. The count starts when a doc opens, so edits stored before a reload aren't in it; that
  is why a disconnected pill with no count says changes are saved on this device rather than
  "0 changes not synced".
- **Tests:** unit tests for the label, the 800 ms delay (fake timers) and the summing (fake
  providers through `createProvider`); `e2e/tests/sync-status.spec.ts` goes offline in Chromium,
  sees the count, comes back, sees "All changes synced", and a second person gets the edits.

## D40. fast-check 4.10.2 for M3's property tests

- **Date:** 2026-12-02
- **Decision:** `fast-check` 4.10.2 (published 2026-09-19; 4.10.3 and 4.11.0 are newer than the
  14-day cutoff of 2026-11-18) as a dev dependency of `@knitpad/web`, where both property suites
  (raw Yjs and the TipTap editor) will live. Its one dependency is `pure-rand` 8.4.2. It is
  maintained (latest 4.11.0 on 2026-11-21) and not deprecated.

## D41. Changes go through pull requests that codewarden reviews

- **Date:** 2026-12-02
- **Context:** Jagrat asked to use codewarden, Jagrat's AI security reviewer for pull requests,
  on knitpad to exercise it more. Its GitHub App reviews pull requests only.
- **Decision:** from M3 on, each task goes on a branch (`m3/<topic>`) and a pull request. CI
  (check, e2e, a preview deploy) and codewarden's review run on it; real findings are fixed on the
  branch, false positives get a `/codewarden fp <reason>` reply (which feeds codewarden's eval
  candidates), and the PR is merged once CI is green and the review is posted.
- **Merging by fast-forward, not on GitHub:** `git switch main && git merge --ff-only <branch> &&
git push`; GitHub then marks the PR merged. Found on PR #1: Vercel's Hobby plan blocked the
  preview ("the commit author doesn't have permission to create deployments") because CI deployed
  GitHub's test merge commit, authored with Jagrat's noreply address; a squash or merge commit made
  on GitHub would carry the same author and block production. So `main` only gets Jagrat's own
  commits, preview deploys check out the PR's head commit, and both deploy steps time out after
  5 minutes (a blocked deployment otherwise shows "Building…" until the job's limit). Branches
  start from the latest `main`, so the fast-forward works without a rebase; never force-push.
- **Privacy:** knitpad stays private. codewarden's hosted reviews run in the public codewarden
  repository's Actions; their run titles show the repository name, PR number and commit SHA, and
  their logs show only IDs, counts, token use and cost (checked on a private-repo run,
  2026-11-28). Findings and code appear only on the knitpad PR. Triage uses codewarden's OpenAI
  budget (lifetime cap US$2; about US$0.0015 per finding in the trial).

## D42. Property tests on raw Yjs: a lossy network model, two invariants (M3)

- **Date:** 2026-12-02
- **Decision:** `apps/web/src/lib/sync/yjs-convergence.property.test.ts` runs fast-check scenarios of
  2 to 4 replicas (fixed client IDs, so tie-breaks replay) making up to 60 random steps: text
  insert and delete (including multi-byte and astral characters such as 🧶), map set and delete,
  array insert and delete, and deliveries. Every replica records each update it emits, its own and
  relayed ones; a delivery sends any of the sender's updates in any order, with repeats, so pairs
  that never deliver are partitions and late dependencies exercise Yjs's pending queue. A final
  full exchange (oldest first or newest first) follows.
- **Invariants:** identical text, map and array JSON and state vectors on every replica, with no
  pending structs or deletes; re-applying every update to every replica emits no update and
  changes neither the JSON nor the state vector.
- **Runs and replay:** `FC_RUNS` (default 100; CI sets 200); a failure prints fast-check's seed,
  path and shrunk counterexample, and `FC_SEED` plus `FC_PATH` replay it (`apps/web/src/test/property.ts`).
- **Checked that it can fail:** with one direction of the final exchange left out, both properties
  failed within 2 runs and shrank to a single insert (2026-12-02). 200 runs of each take about
  1 s on Jagrat's PC.

## D43. Editor-layer property tests, and two things they found (M3)

- **Date:** 2026-12-02
- **Decision:** `apps/web/src/features/editor/editor-convergence.property.test.ts` runs 2 or 3
  headless TipTap editors (jsdom), each bound to its own Y.Doc through `noteExtensions` as in the
  app, through the same lossy network as D42. Commands: typing, deleting ranges, toggling bold,
  italic, strike and code, splitting blocks, joining backward, and toggling headings 2 and 3,
  bullet and ordered lists and blockquotes, at positions a caret can reach. After a full exchange
  every editor's `getJSON()` is identical and every doc's `content` fragment is identical. 200
  runs took 10 to 20 s on Jagrat's PC (1,000 runs passed once, 2026-12-02); the test allows 120 s.
- **Found 1, fixed (`KeepRemoteBlocks`):** TipTap's core `clearDocument` rule (@tiptap/core 3.33.0)
  turns every block into a paragraph when a transaction leaves a fully selected document without
  text. A remote change met those conditions: B had an empty note (a heading and a paragraph)
  fully selected while A's two empty lines arrived. B's editor then showed paragraphs where every
  doc had a heading, the binding never wrote that change to Yjs (it ignores changes made while it
  applies remote ones), and B's next keystroke would have written the loss to everyone. The rule
  skips transactions marked `preventClearDocument`, so `KeepRemoteBlocks` marks every transaction
  that comes from Yjs (`ySyncPluginKey` meta with `isChangeOrigin`: remote changes and undo/redo)
  in `filterTransaction`, which runs before any plugin's `appendTransaction`. Regression tests: the
  counterexample by hand (fails without the extension), and a person's own select-all and delete
  still resets the blocks.
- **Found 2, out of scope:** a position between the two halves of a surrogate pair (inside `🧶`)
  makes the editor and Yjs disagree: Yjs stores U+FFFD for split halves while ProseMirror keeps
  the lone halves until it re-renders. Browsers move the caret by whole characters, so only the
  API can reach such a position; the test maps positions off surrogate pairs. Noted for the M3
  ARCHITECTURE section on what convergence does not guarantee.

- **Addendum (2026-12-02, CI):** a CI run found a counterexample the final exchange missed:
  applying remote updates can emit new ones. Here Yjs's formatting clean-up deleted redundant
  bold markers after a concurrent delete and retype. The test's single round never delivered those,
  so the two docs had equal state vectors but different content (one bold "a", one plain).
  Deletions don't show in a state vector. The real client sends such updates on, and delivering
  them made both identical. Both property suites now exchange until a round produces nothing new
  (`exchangeUntilQuiet` in `apps/web/src/test/yjs.ts`), and 300 runs of each passed. Comparisons
  therefore check content as well as state vectors.

## D44. The e2e test hook `window.__knitpad` is a build-time switch (M3)

- **Date:** 2026-12-02
- **Context:** Playwright tests a production build (`vite build` plus `vite preview`, with the
  service worker), so "non-production builds only" can't key off Vite's mode.
- **Decision:** `apps/web/vite.config.ts` defines `__KNITPAD_TEST_HOOK__` as the literal
  `process.env.KNITPAD_TEST_HOOK === '1'`. `main.tsx` imports `lib/test-hook/knitpad-test-hook.ts`
  dynamically inside `if (__KNITPAD_TEST_HOOK__)`, so every other build constant-folds the branch
  away and emits neither the import nor the chunk. Only `e2e/playwright.config.ts` sets the
  variable. The hook reads docs through the LocalStore (the same live Y.Doc as the editor):
  `currentNote()`, `noteJson(name?)` (content fragment and meta), `stateVectorHash(name?)` (FNV-1a
  64 of the sorted `client:clock` pairs; a fingerprint, not a security hash) and `syncState()`.
- **Asserted in three places:** `npm run check:bundle` (part of `npm run check`, after the build)
  fails if any built JS or HTML contains `__knitpad` or `knitpad-test-hook`;
  `scripts/smoke-web.sh` checks the deployed bundle for both strings (it passed against production
  on 2026-12-02); `e2e/tests/sync-status.spec.ts` reads both people's notes through the hook, so a
  build without it fails the e2e run.
- **Comparing copies:** read every copy in the same poll and compare them with each other. A frozen
  snapshot of one copy can go stale: opening a note can add a change of the opener's own, after
  which no later copy matches the snapshot (the first version of the sync-status check timed out
  that way).
- **Multi-person specs** set a 60 s timeout: two browser contexts took up to 27 s on Jagrat's PC
  while another job held the CPU, against Playwright's 30 s default.

## D45. The three-person convergence suite, with its own restartable sync server (M3)

- **Date:** 2026-12-02
- **Decision:** `e2e/tests/convergence.spec.ts` runs two tests:
  - Three browser contexts open one note and all go offline.
  - They make overlapping edits: A types at the start and bolds "quick"; B types in the middle,
    deletes "fox jumps" and adds a line; C deletes "jumps over" (overlapping B's delete),
    italicises "lazy" and types at the end.
  - They reconnect one by one in a seeded random order. The second test also kills the sync
    server (SIGKILL, no graceful shutdown) while everyone is offline, and starts it again on the
    same SQLite file before they reconnect.
- **Assertions:**
  - Each person's own copy has their edits before reconnecting.
  - Afterwards, all copies, read together through `window.__knitpad`, are identical: content,
    meta and state vector.
  - Every contribution is present, and both overlapping deletes apply.
  - A fourth person who opens the note gets the same document from the server.
- **Own sync server:** `e2e/tests/sync-server.ts` starts `apps/sync/src/index.ts` as a separate
  process on a free port, with documents in a SQLite file in a temp directory. The output goes
  to a log the spec attaches to its result. The e2e build reads the sync URL from
  `localStorage['knitpad:test-sync-url']` (set by `addInitScript`). That read sits behind
  `__KNITPAD_TEST_HOOK__` like the hook (D44), and `check:bundle` looks for the key. Starting the
  server from TypeScript source took about 15 s on Jagrat's busy PC, so the health wait allows
  60 s.
- **Replay:** the seed is in the test's annotations and in the convergence failure message;
  `E2E_SEED=<n>` replays an order.
- **Selection by text:** edits select words through the browser's selection, as a mouse drag
  does. Arrow-key counting put C's edits one character early: other people's carets are inline
  widgets, and each is an extra stop for the arrow keys.
- **Reconnect at once:** the sync client calls the shared socket's `connect()` on the browser's
  `online` event. Before, the app waited out the provider's backoff (1 s doubling to 30 s, with
  jitter) after the network returned. `connect()` cancels the pending retry and tries
  immediately (verified in @hocuspocus/provider 4.8.0).
- **CI:** on pull requests that change sync, storage, editor or convergence-test files, the e2e
  job runs the suite 10 times each with no retries (about 5 minutes). Other runs rely on the
  single pass in the full e2e suite.
- **Local acceptance runs (2026-12-02, `--repeat-each=10 --retries=0`):** the first run, with 4
  workers, failed 6 of 20. In 4, B's Ctrl+End had not reached ProseMirror before Enter (fixed as
  above). The other 2 timed out: 4 workers, each with 3 or 4 Chromium contexts and its own sync
  server, overloaded the 8-thread laptop; one restarted server took 147 s to come up. The rerun
  with 2 workers, CI's default on its 4-vCPU runners, passed 20 of 20 in 7.5 minutes.

- **CI (PR #5, 2026-12-02):** the first CI run of the 10x step failed 8 of 20. Each time, a
  person who opened the note by its URL stayed empty for 20 s, although connected and showing the
  other person's avatar; the server logged nothing unusual. The spec opened contexts from
  `browser` and never closed them, so every finished test left four pages retrying a stopped
  server. After the spec closed its contexts (and skipped `localStorage` in the blank page a new tab
  starts on), the next CI run passed 20 of 20 in 2.5 minutes. The mechanism is not proven: if it
  comes back, the spec attaches every person's sync state and copy of the note (`copies.txt`).

## D46. Long divergence: a test, and a reconnect benchmark (M3)

- **Date:** 2026-12-02
- **Decision:**
  - **Test:** `apps/sync/src/long-divergence.test.ts`. Through a real server, client A
    disconnects (`provider.disconnect()`). B makes 600 edits and A makes 25, one transaction
    each, mostly inserts with some deletes. A reconnects; both must reach the same state vector
    and text within 10 s (a loose bound for slow CI machines), with nothing left unsynced.
  - **Benchmark:** `npm run bench:reconnect` (`bench/reconnect-sync.ts`). It repeats the same
    scenario for N = 500 and N = 2000 remote edits, 10 times each on fresh documents. It records
    the time from A's `connect()` to equal state vectors, the size of the update A was missing,
    and the machine's CPU busy share before and after the runs.
- **First result (2026-12-02, Jagrat's i5-10310U, Windows 11, Node 24.22.1, localhost, in-memory
  SQLite):**
  - N = 500 (9,881 bytes missing): p50 69.9 ms, p95 152.9 ms.
  - N = 2000 (42,282 bytes missing): p50 107.9 ms, p95 218.2 ms.
  - Other programs held the CPU 93 to 97% busy during the run, so these are upper-end localhost
    numbers.
  - With 10 runs per size, p95 is the slowest run.
  - A browser adds IndexedDB and the editor; deployed numbers with real networks are M7 and M8
    work.

## D47. M4 runs in four pull requests, in a fresh session

- **Date:** 2026-12-02
- **Context:** Jagrat asked how many Claude tokens and how much time M4 would take. M3's long
  session re-read a large context on every step, and its seven PRs each needed several rounds of
  CI and review checks. M4 is about 15 to 20 hours of work (an estimate).
- **Decision:** with Jagrat's agreement:
  - M4 starts in a fresh session.
  - It runs in four PRs that keep PLAN's task order. Each PR is reviewed by codewarden and merged by
    fast-forward (D41).
    1. **Accounts and server workspaces** (boxes 1 and 2).
    2. **Board** (boxes 3 and 4).
    3. **Sharing and permissions** (boxes 5 to 7).
    4. **M4 end-to-end tests and acceptance** (box 8).
  - The 10x convergence step still runs only on PRs that touch sync, storage or the editor (D45).
- **Consequences:**
  - Each PR is larger, so its description lists its parts and their tests.
  - Accounts live on the sync server (`/auth/*`, ARCHITECTURE), which is hosted only in M8. In M4,
    Google sign-in uses a local redirect URI that Jagrat adds to the OAuth client; the production
    URI comes with the sync host in M8.

## D48. Accounts and server workspaces: own routes on the sync server, no new dependencies (M4)

- **Date:** 2026-12-04
- **Context:** M4's first PR (D47): PLAN boxes 1 and 2. ARCHITECTURE open question 1 had three
  parts left: an auth library or our own routes, the email sender, and where the routes live (on
  the sync server, D47).
- **Accounts (`apps/sync/src/accounts/`):**
  - **Our own routes, no auth library.** better-auth would bring its own tables and cookies and
    a second Postgres driver (we use postgres.js), for what is a small surface. The rules are plain
    functions (`auth-service.ts`) tested without HTTP; `auth-routes.ts` is the HTTP layer.
  - **Passwords:** argon2id built into Node (`crypto.argon2`, added in 24.7.0; the docs give it no
    stability marker of its own, so the crypto module's Stable applies), at OWASP's minimum
    (19 MiB, 2 passes, 1 lane, about 120 ms here), stored as PHC strings. 12 to 256 characters,
    no composition rules. Sign-in checks a dummy hash for an unknown address, so it takes as long.
  - **Sessions:** an opaque 256-bit token in an HttpOnly, SameSite=Lax cookie (`__Host-` and
    Secure over https), for 30 days; only its SHA-256 is stored. `POST /auth/token` turns the
    session into a 15-minute connect JWT carrying only `sub` and `name`.
  - **Sign-up creates nothing until its link is used.** The sign-up is a pending row (address,
    name, password hash) under the hash of its emailed link (24 hours, once); using the link creates
    the user with that sign-up's password. Registering someone else's address first gains nothing
    (pre-account takeover), and every stored user has a proven address. The answer is the same
    whether or not the address has an account; an existing owner gets a "you already have an
    account" email. Emails contain no text a stranger chose (no names).
  - **Password reset:** a 1-hour, single-use link; the new password ends every session.
  - **Google:** the OpenID Connect code flow with PKCE (S256), a `state` bound to the browser by a
    signed 10-minute cookie (its key is derived with HKDF, so it can't pass as a connect token), and
    a `nonce`. jose verifies the ID token against Google's keys (issuer, audience, expiry, RS256),
    and the address must be verified. It links to the account with the same address, or creates
    one without a password. No OIDC library: jose was already here, and the flow is short and
    tested against locally generated keys. The callback is `/auth/google/callback` (PLAN said
    `/auth/callback`), so another provider such as latchkey can have its own.
  - **Mail:** Resend's HTTP API through `fetch`, no SDK. `MAIL_TRANSPORT=outbox` (the default)
    keeps messages in memory at `GET /dev/outbox` for development and e2e; production refuses it.
  - **CSRF and CORS:** every POST needs an `Origin` in ALLOWED_ORIGINS and a JSON content type;
    CORS with credentials answers those origins only.
  - **Rate limits** (in memory; one instance): sign-in 10 per address and 30 per client per 15
    minutes; emails 5 per address and 10 per client per hour; link use 30 per client per 15 minutes.
  - **One site:** the cookie is SameSite=Lax, so the web app and the sync server must be the same
    site. Locally both are `localhost` (the e2e build now reaches its server as `localhost`, not
    `127.0.0.1`). In M8 the sync host needs a name under jagratarora.com, not a `*.fly.dev` one.
- **Workspaces:**
  - `workspaces` and `memberships` tables. "Publish this local workspace" is `POST /workspaces`:
    the id is registered with the user as owner (201; 200 if already a member; 409 if another
    account has it). The client then syncs it and the CRDT merge uploads its local history.
    Someone who learns a local workspace's id (from a URL) and publishes it first only blocks its
    owner from publishing it under that id: the owner's client never connects to a workspace it
    isn't a member of, so nothing leaks. Publishing a copy under a new id is left for later.
  - `onAuthenticate` gives an account token the user's role from `memberships` on every connect.
    A grant token (`ws` and `role`, from `/dev/token`) is honoured only with DEV_AUTH; share links
    (M4's third PR) add their own check.
  - **Web:** an account store (the last session is cached on the device, so a reload offline still
    knows which workspaces sync) and a `SyncAccess` the sync client reconciles against: signing in,
    publishing and signing out start or stop sync for open docs without a reload. Signed in,
    presence shows the account's name. Sign-out waits for the server, since only it can end the
    HttpOnly session. The status pill treats "nothing open syncs" as local-only.
  - **E2E:** the sync and convergence specs keep dev grant tokens (they test sync, not sign-in).
    `accounts.spec.ts` sets `knitpad:test-accounts` and runs the real rules end to end. The bundle
    check now also fails if a production build contains `/dev/token`.
- **Storage:** a small SQL layer (`apps/sync/src/db/`) with SQLite and Postgres versions of one
  interface, and a migration runner (`schema_migrations`; an advisory lock on Postgres). The
  document store keeps its own connection (D31). Timestamps are milliseconds; hashes are hex text.
  One contract suite runs on both databases.
- **Found on Neon (2026-12-04):** Neon ignores a `search_path` startup parameter on both endpoints,
  and accepts `options=-c search_path=…` only on the direct one. The first Postgres run of the new
  suite therefore created its tables in `public` of the Neon database instead of throwaway schemas;
  they were dropped straight away (nothing else was there). `openPostgresDatabase` now sets the
  schema through `options`, checks `current_schema()` and refuses to open if it differs, and the
  suite uses the direct endpoint. Production uses `public`, which needs neither. The suite then
  passed against Neon, 37 of 37, leaving nothing behind.
- **No new dependencies.**

## D49. The board: our own fractional keys, Pragmatic drag and drop, our own keyboard path (M4)

- **Date:** 2026-12-04
- **Context:** M4's second PR (D47), PLAN boxes 3 and 4. Two choices were open: a fractional-index
  library, and a drag-and-drop library (ARCHITECTURE open question 4).
- **Fractional keys: our own (`packages/shared/src/fractional-index.ts`), no library.**
  - Keys are base-62 digit strings read as fractions, compared as plain strings.
  - `keyBetween` picks a random digit inside the gap and adds two random digits. When two people
    drop cards into the same gap at once (offline, say), they almost never get the same key.
    `fractional-indexing` (rocicorp, 4.0.0) is deterministic: both would get the same key, and
    nothing could later be placed between the two cards.
  - Equal keys still sort totally, by (key, id). A move into a gap between equal or malformed
    neighbours lands just past them rather than failing.
  - Appends and prepends take small steps, so keys grow about one digit per 15 cards added at the
    same end. Keys are capped at 1024 characters as input, which allows some 15,000 appends to one
    column end. Re-keying a column would be the remedy if a board ever got there.
  - Property tests (fast-check) check two things for any bounds: the key lands strictly between
    them, and any sequence of inserts keeps a list sorted.
- **Board operations (`packages/shared/src/board.ts`):** add, rename and delete columns; add, edit,
  delete and move cards. A move writes the card's `columnId` and `position` in one transaction
  (D9).
  - `readBoard` derives the view on every read: it sorts, groups and skips malformed entries.
  - Deleting a column deletes the cards in it, as this device sees them. A card moved into a column
    that someone deletes at the same time shows at the top of the first column, marked
    "recovered". With no columns left, it is listed as waiting for one.
  - Delete beats a concurrent edit.
  - fast-check runs 2 to 4 replicas with random operations and random partial syncs. After a full
    exchange it checks three properties: every replica shows the same board, every existing card
    appears exactly once, and each column's order is total.
  - fast-check 4.10.2 (D40) is now also a dev dependency of `@knitpad/shared`.
- **Drag and drop: Pragmatic drag and drop.**
  - Packages: `@atlaskit/pragmatic-drag-and-drop` 4.0.0 and `-hitbox` 3.0.0, both published
    2026-09-24, Apache-2.0, maintained by Atlassian. Three small dependencies: `raf-schd`,
    `bind-event-listener`, `@babel/runtime`.
  - We import the non-deprecated entry points (`adapter/element-adapter`, `utils/combine`,
    `closest-edge/*`).
  - Rejected: `@dnd-kit/core`, which has had no release since 2024-12 (the classic line is in
    maintenance), and `@dnd-kit/react`, which is still 0.x.
  - Pragmatic leaves keyboard support to the app, and that suited us: the keyboard path is our
    own (below), testable in jsdom, with announcements in our words.
- **The keyboard path (`apps/web/src/features/board/`):**
  - On a card's grip button, Space or Enter picks the card up. Up and Down move it within the
    column; Left and Right move it to the neighbouring column at the same height. Space or Enter
    drops it, and Escape cancels; tabbing away cancels too.
  - The card is shown in place as it moves; nothing is written until it drops. Focus stays on the
    grip, also when the card moves to another column's list.
  - Every step is announced in an `aria-live` region ("Ship it: column Doing, position 2 of 3.").
  - Pointer drops and keyboard drops share one slot model (`board-model.ts`, unit-tested) and end
    in the same `moveCard`.
- **UI:**
  - Boards are listed in the sidebar under Notes. A new board offers "To do, Doing and Done" as a
    starting set. Columns scroll sideways on a phone.
  - Board titles live in the workspace index, like note titles. Each board doc's meta records
    `createdAt` once.
  - A Playwright spec drags cards with the mouse, moves one with the keyboard, reloads, and checks
    that a second browser saw every move live.

## D50. Share links, read-only viewers, and clearing a device (M4)

- **Date:** 2026-12-04
- **Context:** M4's third PR (D47), PLAN boxes 5 to 7.
- **Share links (server):**
  - Table `share_links` (migration 2): workspace, permission (view or edit; a link never grants
    owner), creator, creation time, an optional expiry of 1, 7 or 30 days, and revocation time. The
    token is 32 random bytes; only its SHA-256 is stored, and it is shown once, in the creation
    answer.
  - Who may share: members whose role allows `workspace.share` (owners and editors). Routes:
    `POST /workspaces/:id/shares` to create, `GET` the same path to list working links,
    `POST /workspaces/:id/shares/:shareId/revoke` to revoke.
  - Opening a link is `POST /shares/redeem`. It returns a 15-minute grant token with the workspace,
    the role and the link's id (`sid`). It works without an account (the `sub` is then
    `guest-…`); signed in, the token names the person. Rate limit: 60 per client per 15 minutes.
  - `onAuthenticate` gives a grant token with `sid` the role the link grants _now_, read from the
    database on every connect. A revoked or expired link, or a document in another workspace, is
    refused, whatever the token claims.
  - **Revocation acts at once, not at the next connect.** The server closes the document
    connections that authenticated through the revoked link, with the reason `share link
revoked`; other members' connections are untouched.
    - First attempt: closing every connection of the workspace. Tests showed the Hocuspocus 4
      provider does not re-authenticate after a document-level close, so members' sync would
      have stopped silently.
    - The client treats that close reason, or a refused authentication, as a denial. It asks the
      server once more (redeeming the link again). If the link no longer works, the grant ends:
      the workspace stops syncing on that device, and what the device already had stays, shown
      read-only under "Access ended". A link can stop future access; it can't take back what was
      read, and pretending otherwise (deleting it silently) would surprise more than protect.
- **Share links (web):**
  - `/s/<token>` opens a link. The redeemed grant is kept on the device in `knitpad:shares`
    (localStorage; the links are bearer secrets, removed by "clear this device"). The page
    replaces itself in history, then opens the workspace.
  - Sync access now covers shared workspaces; membership wins when both apply.
  - The share dialog, for members who may share, is a native modal `<dialog>`. It is labelled and
    described, the page behind it is inert (so focus stays inside), Escape closes it, and focus
    returns to the Share button. In it you choose view or edit and an expiry, create a link, copy
    it, list working links and revoke them.
  - jsdom has no `showModal`; the test setup adds a minimal stand-in.
- **Read-only for viewers (box 6):** a viewer, by membership or a view link, sees the note editor
  with `editable: false` and `aria-readonly`, no formatting toolbar, a read-only title, and a
  "View only" notice. The board shows no grips, edit or delete buttons, forms or drag and drop.
  "New note" and "New board" are disabled. Viewers write nothing, not even meta, since the server
  drops a viewer's updates (D32) and they would only diverge locally.
- **Sign out and clear this device (box 7):**
  - An account-menu action, behind a confirmation. The confirmation says that workspaces never
    published are deleted too, and warns when changes haven't synced yet.
  - The session is ended on the server first, because the cookie is HttpOnly. Offline, nothing is
    deleted, so nobody is left signed in with an empty device.
  - Then sync stops, every open doc closes (`LocalStore.closeAll`), every IndexedDB database named
    `ws/…` (y-indexeddb names each doc's database after the doc) and every `knitpad:` localStorage
    key are deleted, and the app restarts with a full reload. The service worker's cached app
    files stay: they hold no notes.
  - It needs `indexedDB.databases()` (Chrome, Safari, and Firefox 126 or later); without it, the
    action reports an error and deletes nothing.
- **Found while testing: the cause of D45's occasional convergence failure.** The spec typed right
  after "New note", before the title had focus, so on a busy machine the first person's keystrokes
  went nowhere. The `copies.txt` attachment added in D45 showed it: person A's own copy was empty,
  identical to B's. The convergence and sync-status specs now wait for the title to take focus,
  as the other specs already did.

## D51. M4 acceptance: sharing end to end, the server's refusal read off the wire, and one Yjs on Windows

- **Date:** 2026-12-07
- **Context:** M4's fourth PR (D47): PLAN box 8 and the milestone's acceptance.
- **The spec** (`e2e/tests/sharing.spec.ts`), in accounts mode with the real rules:
  - The owner signs up, publishes the workspace of a note, and creates a view link and an edit
    link in the share dialog.
  - A view-link guest without an account sees "Shared with you, Can view". The editor is
    `aria-readonly`, the title isn't editable, there is no toolbar, "New note" is disabled, and
    typing changes nothing.
  - An edit-link guest edits live with the owner; the viewer reads both, live.
  - The owner revokes the view link. The viewer's device shows "Access ended" at once, and again
    after a reload, with its copy still there and read-only. The edit link keeps working. Opened
    on a new device, the revoked link says it expired or was revoked.
  - Boards: the owner and an edit-link guest go offline and move one card to different columns.
    Back online, both show it once, in the same column (Doing or Done, whichever move wins).
- **The server half of "a viewer can't change the note":**
  - The e2e-only hook (`window.__knitpad`, D44) gains `forceText`. It writes a paragraph straight
    into the open note's Y.Doc, past the read-only editor, as a modified client could.
  - Hocuspocus 4 answers every update with a SyncStatus message (type 8): 1 if it applied the
    update, 0 if not, and always 0 on a read-only connection. The spec reads the viewer's
    WebSocket frames (`e2e/tests/sync-frames.ts`) and waits for that 0 for the note. Only then does
    it check that the owner's copy, and that of a device that joins later, lack the text. Waiting
    for the server's answer replaces a fixed sleep.
  - Checked by mutation: with the server's `readOnly` forced off, the spec fails at that wait.
  - The provider ignores a 0 (only a 1 lowers its unsynced count), so a viewer's dropped change
    would count as unsynced for good. Viewers write nothing (D50), so this doesn't arise.
- **Found: on Windows, a build from `c:\…` bundled Yjs twice.** Two runs of the new spec failed
  the same way: "New note" created nothing. The trace showed the click did arrive. The handler
  threw Yjs's "Unexpected content type", and every page logged "Yjs was already imported".
  - The served bundle held two copies of Yjs, though `node_modules` has one. Building with a
    lowercase drive letter in the working directory reproduced it byte for byte; `C:\…` gave one
    copy. The app's own files took the drive letter from the working directory, while
    `@knitpad/shared`, reached through its workspace symlink, resolved to the native real path
    (`C:\…`). Each side then imported its own Yjs, so `addDocEntry` put one copy's `Y.Map` into the
    other copy's doc.
  - Fix: `apps/web/vite.config.ts` sets `root` to the native real path of its folder. Builds from
    `c:\…` and `C:\…` are now identical, with one Yjs, and 63 kB smaller than the broken one. Linux
    (CI, Vercel) was never affected; the deployed site had one copy.
  - How a lowercase path reached Playwright's build in those runs isn't pinned down: the same
    command passed in other runs. With the fix, it no longer matters.
  - Vitest's own Windows problem from `c:\…` (SETUP.md) is separate: its config doesn't use
    `vite.config.ts`.
- **Also found while investigating:** a click during a route's view transition (180 to 320 ms,
  D28) is lost. Chromium hit-tests pointer events to the root element while one runs, and
  `::view-transition { pointer-events: none }` doesn't change that (checked with real mouse
  clicks). Playwright's hit-target check waits it out (no click lost in 25 tries), so the specs
  are unaffected. A person clicking within about 300 ms of a route change can hit it; the
  transitions stay (D28), and it is listed under failure handling in ARCHITECTURE.
- **Local e2e runs use 2 workers** (`e2e/playwright.config.ts`; CI keeps Playwright's default).
  With the two new multi-browser specs, the default of 4 workers starved this PC (57% CPU busy
  before the run): 2 and then 3 of 16 specs timed out, and a run took 4.0 min. With 2 workers,
  16 of 16 passed in 2.6 min.
- **Shared e2e helpers:** `account-helpers.ts` (a device in accounts mode, sign-up with the
  emailed confirmation, the dev outbox) and `sync-frames.ts`.
- **No new dependencies.**

## D52. A privacy page, so Google sign-in can be published

- **Date:** 2026-12-07
- **Context:** Google won't take the OAuth app out of Testing without a privacy policy link; the
  Publish button stayed disabled after the rest of the Branding page was filled in. Jagrat added a
  Google account as a test user meanwhile, and asked Claude to do the rest.
- **Decision:**
  - `/privacy` (`apps/web/src/routes/privacy.tsx`), linked from a footer on every page. It says what
    is stored on the device and, with an account, on the server; where (Neon, AWS US East (Ohio));
    the services involved (Vercel, Neon, Resend, Google sign-in); the cookies; what isn't done (no
    analytics, advertising or tracking; logs hold no note contents, passwords, tokens or IP
    addresses); and how to delete data. Each statement was checked against the code; the page
    must change in the same pull request as anything it describes.
  - It says that accounts and sync aren't live yet, and that the sync server's host will be named
    when it is (M8).
  - **Contact:** the contact form on jagratarora.com (`#contact`), so no email address goes into the
    repo (Hard rule 8).
  - **Deleting an account:** on request through that form for now; a delete button is added to
    PLAN M8.
  - **Outcome:** with the link in Branding, Jagrat published the app; it is In production
    (2026-12-07). It asks only for `openid email profile`, Google's non-sensitive scopes.
- **Also:** the web Vitest project pins `VITE_SYNC_URL` to empty. SETUP.md has developers set it in
  the root `.env` to use accounts, and the app-shell tests, which read that file, expect no sync
  server; with it set, one failed locally.
- **No new dependencies.**

## D53. M5's pull requests, and per-user undo for notes and boards

- **Date:** 2026-12-08
- **Context:** M5 starts. Its five boxes are grouped into pull requests as M4's were (D47). Box 1 is
  per-user undo: each person's undo takes back their own changes, never a collaborator's.
- **Pull requests (proposed; Jagrat can regroup):**
  1. `m5/undo`: box 1, per-user undo for notes and boards.
  2. `m5/versions`: boxes 2 to 4, the snapshot strategy (ARCHITECTURE open question 2), the server's
     `versions` table with automatic and named versions and retention, and IndexedDB versions for
     local-only workspaces behind the same API.
  3. `m5/history`: box 5, the history panel, preview and restore (undoable), and the M5 acceptance
     end-to-end test.
- **Notes:** kept as they are. TipTap Collaboration 3.33.0 brings y-prosemirror's UndoManager (D23),
  which tracks only transactions from this editor's binding, so changes from other replicas and the
  app's own writes (the title, `LOCAL_ORIGIN`) are never undone. `editor-undo.test.ts` proves it with
  two headless editors on live-synced replicas; making the editor track remote changes too fails 2
  of its 3 tests. The shortcuts (Mod-Z, Shift-Mod-Z, Mod-Y) and toolbar buttons were already there.
  The note and board titles are plain inputs and keep the browser's own undo.
- **Boards:** `createBoardUndoManager` (`packages/shared/src/board-undo.ts`): a Yjs UndoManager over
  `columns` and `cards` (not `meta`) that tracks `LOCAL_ORIGIN` only, with three settings that the
  tests forced:
  - **`ignoreRemoteMapChanges: true`.** A new board property (rounds of concurrent changes by two
    replicas, a two-way sync, then random undo and redo) found that with Yjs 13.6.33's defaults cards
    vanish from every replica: undoing a move that had won over a concurrent move empties the card's
    column and position, and undoing a delete after someone moved the card brings it back with its
    title only. With the defaults that property fails 10 runs in 10 at 100 cases each. With the
    option, undo is a write like any other: it puts back what this step changed and brings deleted
    cards back whole, and if someone changed the same field since, the last write (the undo) wins.
    Considered: keeping the default and refusing the empty fields with a `deleteFilter`. That fixed
    the first case (mutation-checked) but not the second, which needed per-step juggling of Yjs's
    stacks.
  - **A `clear` that releases nothing.** Yjs keeps deleted items an undo step may restore, and its
    `clear` (run on the redo stack by every new change) releases the dropped steps' items and all
    their ancestors, with no count of who else needs them. A card restored by an earlier undo can
    then be garbage-collected once someone deletes it, and undoing an older step that refers to it
    throws inside Yjs (a `TypeError`), whichever way the option above is set. The property found it
    about once in 5,000 cases; a unit test now replays it, and fails without the override. Cost: items
    this person's steps deleted stay in memory until the board closes. Not yet reported to Yjs:
    that is a public post, so it is Jagrat's call.
  - **`captureTimeout: 0`.** Every board change is one deliberate action (a move, a rename committed
    with Enter, a delete), so each is one step; Yjs's 500 ms merge is meant for typing. "Add To do,
    Doing and Done" now writes its three columns in one transaction, so it is one step.
- **Board UI:** Undo and Redo buttons above the columns (`aria-disabled` rather than `disabled`, so
  focus stays put after the last undo), and Ctrl or Cmd+Z, Ctrl or Cmd+Shift+Z and Ctrl+Y anywhere
  on the board page except in a text field or a dialog, which keep their own undo. Each press is
  announced ("Undone.", "Nothing to undo."). Viewers get neither. One manager per open board doc,
  so history survives re-renders; Yjs destroys it with the doc. The undo and redo icons moved to
  `components/undo-redo-icons.tsx`, shared with the editor toolbar.
- **Tests:** 23 shared unit tests (every operation undone and redone, only local changes, the
  concurrent cases above); the board property tests take random undo and redo, plus the new rounds
  property, and pass 3 batches of 5,000 cases each; web tests for the shortcut rule, the board's
  buttons, keys and announcements, a change from another device that undo leaves alone, and
  viewers; the editor's two-replica test.
- **Known limit:** the editor keeps y-prosemirror's UndoManager with Yjs's defaults, so the two Yjs
  issues above could in principle reach the editor (an attribute such as a heading level, or an old
  step about a restored block). Not seen; the editor property test doesn't undo yet.
- **No new dependencies.**

## D54. Versions: full copies with retention, kept beside documents, asked for over the doc's connection

- **Date:** 2026-12-08
- **Context:** M5 boxes 2 to 4 (ARCHITECTURE open question 2): how versions are stored, when they
  are taken, and how clients reach them, for synced and for local-only documents alike.
- **Decision:**
  - **Full copies** (`Y.encodeStateAsUpdate`) per version, not Yjs snapshots. Snapshots need
    `gc: false`, so every live document would keep its deleted content forever (and D53 showed how
    much the undo manager already depends on what garbage collection keeps). Restore is a forward
    edit from a copy (ARCHITECTURE, Restore a version), so diffs aren't needed.
  - **When:** the rules are in `packages/shared/src/versions.ts`, used by the server and the
    browser. An automatic version after a store when the newest automatic one is at least 10
    minutes old, or when the last person leaves; never for a state already saved (SHA-256). Named
    versions on request, up to 50 per document, names trimmed to 80 characters. Notes and boards
    only, not the workspace index.
  - **Retention:** named versions stay; of the automatic ones, the newest, the newest of each hour
    for a day and of each day for 30 days. Applied after each automatic version.
  - **Server:** a `versions` table created by the document store beside `documents` (SQLite and
    Postgres, as D31), with a contract test for both. The logic is in `versions/version-service.ts`;
    the Hocuspocus hooks only call it. A failed automatic version is logged and never fails the
    document's store.
  - **Transport:** Hocuspocus stateless messages on the document's own connection, so the
    connection's role applies as it is: everyone on the document can list and read; viewers can't
    name one. No new HTTP routes or auth. Replies carry the request's id; `versions/changed` goes to
    everyone on the document. Both sides parse with zod.
  - **Local-only documents:** the same rules in IndexedDB (`knitpad:versions`), saved a couple of
    seconds after edits settle when due, and when the document is left or the page is hidden.
    Without IndexedDB there are none (the documents are in memory then, which the app already
    says). A failed save shows a notice. Clearing the device deletes the database.
  - **One API:** `VersionSource` (`list`, `create`, `get`, `subscribe`), with a server and an
    IndexedDB implementation; `useVersionSource` picks by whether the document is syncing. The
    history panel (box 5) uses only this.
- **Considered:** HTTP routes for versions (a second auth path for cookies and share grants), and
  Yjs snapshots (above).
- **Tests:** shared rules (timing, unchanged states, retention buckets, message parsing); store
  contract (SQLite; Postgres with `TEST_DATABASE_URL`); the service with a fake clock; real clients
  over WebSockets (an editor names a version, a viewer hears of it, reads it and is refused naming
  one; an automatic version when the last person leaves); the IndexedDB source and the server
  source with a fake channel (offline, timeout, errors); clearing the device.
- **No new dependencies.**

## D55. Restoring a version: change the live document into it, as one undo step

- **Date:** 2026-12-08
- **Context:** M5 box 5 and the acceptance test: a history panel, a read-only preview, and restore
  that reaches every client and that undo reverts (ARCHITECTURE, Restore a version).
- **Decision:**
  - **Notes** restore through the editor: the version's fragment, read from a scratch Y.Doc as
    ProseMirror JSON (`yXmlFragmentToProsemirrorJSON` from @tiptap/y-tiptap, already a dependency),
    is set as the editor's content. The binding writes only the difference, as one change the
    editor's own undo tracks (D53); its capturing is stopped before and after, so the restore is
    exactly one undo step. Writing the fragment directly with the app's origin was the alternative,
    but the editor's undo only tracks the binding's own changes, so it couldn't be undone.
  - **Boards** restore with `restoreBoard`: delete what the version lacks, re-create what is missing
    under the old ids, and set only fields that differ, in one transaction with the local origin
    (the board undo manager's tracked origin). It never replaces the columns or cards maps.
  - The **title** of a note isn't restored: it is renamed in place in the workspace index and the
    note's meta, outside the editor's undo, so restoring it would make undo incomplete.
  - **UI:** one `VersionHistory` component for both, on `VersionSource` (D54): a History button and a
    native modal dialog (as the share dialog, D50), versions newest first, a form to name the
    current state, a preview (a non-collaborative, read-only TipTap editor for notes; columns and
    cards for boards), and Restore behind a confirmation. Viewers see versions but can't name or
    restore. A failed restore keeps the dialog open and says so.
- **Tests:** `restoreBoard` unit and convergence tests (concurrent edits, two replicas restoring
  different versions at once, malformed entries, no-op when equal); the board property tests save
  and restore versions at random and check that each restore reproduces its version exactly (two
  batches of 3,000 cases pass); note restore with two live-synced headless editors (equal to the
  version on both, one undo step, never merged with typing, empty and unreadable versions); the
  dialog in components; and the M5 acceptance in Playwright with two browsers, for a note and a
  board.
- **No new dependencies.**

## D56. M6's pull requests, and the on-device embedder: ONNX Runtime Web, arctic-embed-xs, WebAssembly

- **Date:** 2026-12-08
- **Context:** M6 box 1: run a small embedding model in a Web Worker (WebGPU, with a WebAssembly
  fallback), measure its download size and first-load time, and choose the model.
- **Pull requests:** `m6/spike` (box 1), `m6/index` (boxes 2 and 3: chunking, re-embedding, the
  vector store and its benchmark), `m6/search` (boxes 4 to 6: the palette, the privacy e2e, the
  relevance check and the acceptance).
- **Dependencies, instead of the planned `@huggingface/transformers`:** `onnxruntime-web` 1.31.1
  (MIT, published 2026-10-26) and `@huggingface/tokenizers` 0.2.0 (Apache-2.0, 2026-09-07, no
  dependencies): the two browser parts transformers.js runs on. transformers.js 4.3.2 also depends on
  `onnxruntime-node` 1.30.0 (301 MB unpacked, whose install script downloads CUDA binaries from
  NuGet on Linux x64, outside the lockfile's integrity checks) and `sharp`, neither used in a browser,
  and pins a development build of onnxruntime-web. What we write instead is small and unit-tested
  (`features/search/embed.ts`: batching, truncation that keeps `[SEP]`, mean or CLS pooling,
  normalisation). Transitive: onnxruntime-common, protobufjs, flatbuffers, long, guid-typescript,
  platform. npm 12's install-script policy blocked protobufjs's postinstall, which only prints a
  version-scheme warning; it stays blocked.
- **Model: snowflake-arctic-embed-xs** (Apache-2.0, 22M parameters, 384 dimensions, CLS pooling, a
  query prefix), int8 weights (23.7 MB, 16.0 MB gzipped), inputs cut at 256 tokens. The other
  candidate, all-MiniLM-L6-v2 (Apache-2.0), is the same size and measured about as fast (the two
  traded places between runs on this laptop), but its publishers' MTEB retrieval score (nDCG@10) is
  41.95 against arctic-embed-xs's 50.15 (Snowflake's model card). Those scores are the publishers',
  not ours; box 6 measures recall on our own fixture. English only.
- **Device: WebAssembly.** Measured on an Intel UHD (gen-9) laptop GPU in Edge
  (`bench/results/embedding-spike-local-2026-12-08.json`, 5 runs, medians), arctic-embed-xs:

  | Runtime and weights | First visit downloads (gzip) | First load | Query  | Per passage (batch of 32) |
  | ------------------- | ---------------------------- | ---------- | ------ | ------------------------- |
  | WebAssembly, int8   | 19.9 MB                      | 3.1 s      | 24 ms  | 89 ms                     |
  | WebGPU, fp16        | 49.1 MB                      | 8.9 s      | 69 ms  | 24 ms                     |
  | WebGPU, int8        | 23.2 MB                      | 8.7 s      | 411 ms | 168 ms                    |

  WebGPU with fp16 weights only wins on long batches, which indexing runs in the background over
  changed blocks only; queries, start-up and the download all favour WebAssembly. Quantized (int8)
  nodes have no WebGPU kernels and run on the CPU, which makes that mix slowest. So the app runs on
  WebAssembly and ships int8 weights only; the WebGPU path stays in the code (`device: 'auto'`) for
  the benchmark, to measure again on other hardware in M7. The load times are over localhost: they
  hold compiling the WebAssembly and creating the session, not network transfer, which wasn't
  measured.

- **Only the runtime in use is fetched:** the worker imports `onnxruntime-web/wasm` (14.8 MB of
  WebAssembly, 3.8 MB gzipped) or, for WebGPU, `onnxruntime-web/webgpu` (28.7 MB, 7.2 MB gzipped),
  dynamically, one thread (no cross-origin isolation, so no shared memory).
- **Model files from our own origin:** `scripts/fetch-models.mjs` downloads them at build time from
  the pinned Hugging Face commit, checks each file's size and SHA-256 (a mismatch fails the build),
  and puts them under `public/models/<model>/<commit>/` (gitignored); everything else there is
  removed, so a build ships only the search model. Served with a year-long immutable cache (the
  path holds the commit). No third-party origin in the CSP, and nothing about the user reaches
  Hugging Face. CI caches the folder, keyed by `models.ts`.
- **CSP:** `script-src` gains `'wasm-unsafe-eval'`, which allows compiling WebAssembly and nothing
  else (JavaScript `eval` stays blocked). A control run without it fails to start the runtime, and
  the search e2e spec runs under the production CSP from `vercel.json`.
- **Tests:** the embedding math (`embed.test.ts`); an e2e spec that loads the real model in the
  worker under the production CSP and checks unit vectors and that a query ranks the matching
  passage first; the benchmark (`npm run bench:embedding`, Edge, needs a build with
  `KNITPAD_ALL_MODELS=1 KNITPAD_TEST_HOOK=1`). The e2e and the benchmark reach the worker through
  the e2e-only test hook (D44), so production bundles carry none of it.

## D57. The search index: chunks per block, one IndexedDB record per note, brute-force top-k

- **Date:** 2026-12-08
- **Context:** M6 boxes 2 and 3: chunk notes, re-embed only what changed, store the vectors in
  IndexedDB, rank by cosine similarity in the worker, and benchmark at 10k chunks.
- **Chunks:** a note's title, then each text block (paragraph, heading, code block) wherever it
  sits (lists, quotes), in document order, with its block number, so a result can jump to the
  block (box 4). Whitespace is collapsed, empty blocks are skipped (but counted), and a chunk is cut
  at 2,000 characters (the model reads about the first 256 tokens). Board cards aren't indexed:
  their titles are a few words, and a card linked to a note is found through the note.
- **Only changed text is embedded:** each chunk's key is the SHA-256 of the model (name and pinned
  commit) and its text; a note's state key hashes the model and all its chunks. Re-indexing a note
  first compares state keys (unchanged, or only formatting changed: one read, nothing embedded),
  then reuses the vector of every chunk whose text it already had, and embeds the rest. A new model
  changes every key, so everything is embedded again.
- **Debounce:** the main thread re-indexes a note 1.5 s after its last change
  (`note-indexer.ts`); a workspace change (a note deleted here or elsewhere) drops deleted notes
  from the index 1.5 s after it settles; an `indexAll` pass covers every note (an unchanged one
  costs a lookup). The indexer reads notes through the local store, so an open note is the
  editor's own Y.Doc. When indexing starts, and with it the model's first download (19.9 MB
  gzipped, D56), is box 4's decision, with the palette.
- **Store: one record per note** in its own database `knitpad:search` (keyPath `docName`, index
  `workspaceId`): the note's chunks and one `Float32Array` of all their vectors. The first layout,
  one record per vector, took 3.0 s to read 10k chunks back and 9.7 s to write them in Edge (one
  trial run of the benchmark, not kept);
  IndexedDB's cost is per record, and per note it is 0.17 s and 0.86 s. That gives up reusing a
  vector across notes, which matters little (the same paragraph in two notes is rare). The store
  keeps one connection and closes it on `versionchange`, so "Sign out and clear this device" (which
  now deletes every `knitpad:` database) never waits on it.
- **Ranking:** brute force: one dot product per chunk over unit vectors (cosine similarity), keeping
  the best k in a sorted array. The worker keeps a workspace's vectors as one matrix in memory
  after the first search, until a change in that workspace drops it. The scan grows linearly with
  the chunk count (21 ms at 10k on this laptop); an approximate index (HNSW) can come if workspaces
  grow by an order of magnitude. Unrolling the loop saved about 8 ms per 10k chunks in Node; not
  done, for clarity.
- **Measured** (`npm run bench:search`, `bench/results/search-top-k-local-2026-12-08.json`: 10,000
  chunks as 100 notes × 100 blocks with random unit vectors, 384 dimensions, top 10, Edge 158 on an
  i5-10310U, 5 runs, medians with p95): writing 857 ms (1,338); reading back into a matrix 172 ms
  (246); the scan alone 20.9 ms (33.8); a search through the worker, embedding the query
  included, 70 ms (93), which meets ARCHITECTURE's target of under 100 ms; the first search in a new
  worker, which also reads the index, 534 ms (694).
- **Tests:** chunking through the real editor; the index with a fake embedder (only changed text
  embedded, unchanged notes skipped, deleted notes forgotten, the cached matrix dropped on change);
  the store in fake-indexeddb, including deletion while open; top-k against a full sort (property
  test); the indexer's debounce with fake timers; an e2e test in which a second worker finds the
  index on disk and re-embeds only the edited block.
- **No new dependencies.**

## D58. The search palette, when search starts, offline model caching, and the relevance check

- **Date:** 2026-12-08
- **Context:** M6 boxes 4 to 6 and the milestone's acceptance: a Ctrl/Cmd+K palette whose results
  open the note at the block, a privacy e2e test, the model cached for offline use, and recall on a
  labelled fixture.
- **When search starts:** the first time the palette opens (button or Ctrl/Cmd+K), which is when the
  model is first downloaded (19.9 MB gzipped, D56): a person who never searches never downloads it.
  That sets `knitpad:search-enabled` in localStorage; later visits start search a second after the
  workspace opens, so the index catches up with edits made elsewhere before the next search. A note
  open in the editor is re-indexed 1.5 s after each change (D57), whoever made it. The session
  (`search-session.ts`) lives per workspace in `SearchProvider`; the router context supplies the
  worker factory, so jsdom tests pass a fake. "Clear this device" removes the flag with the other
  `knitpad:` keys.
- **Palette** (`search-palette.tsx`): a native modal `<dialog>` with the WAI-ARIA combobox pattern
  (list autocomplete): the field keeps focus, the arrow keys move `aria-activedescendant` through
  the `listbox`, Enter or a click opens the result, Escape closes. Searches run 200 ms after typing
  stops, and again when the session moves from loading to indexing to ready, so results asked for
  during indexing don't stay stale. Results show the note title and the block's text; notes deleted
  since they were indexed are left out. A status line (`role="status"`) says what is happening,
  including the one-time download. No score cut-off yet: the top 8 always show, best first.
- **Jump to the block:** a result navigates to the note with `?block=N`. The editor waits for the
  Yjs binding to fill it, finds the n-th text block (counted as the chunks count them, a test pins
  the two together), puts the cursor there, centres it, and lights it for 2 s with a ProseMirror
  node decoration (a class added by hand would be undone by ProseMirror's DOM observer). It then
  drops `block` from the address, without a view transition, so choosing the same result again
  jumps again.
- **Offline:** the service worker caches the model files and the runtime's WebAssembly
  (`/models/…`, `/assets/ort-wasm*.wasm`) cache-first the first time search fetches them, not on
  install, so the precache stays at 1,412 KiB. Their URLs change with their content, so a cached
  copy is never stale. The WebGPU runtime is left out of the precache; the app doesn't use it (D56).
- **Privacy e2e** (`e2e/tests/search.spec.ts`): two notes, a search, the jump, then offline: a
  reload and a second search with the network off. Every request the browser context made, address
  and body, is checked for the notes' distinctive words and both queries; WebSockets may only go to
  the sync server, whose frames carry note edits as always but never a query.
- **Relevance:** `bench/fixtures/search-relevance.json`: 10 notes (47 blocks) and 28 questions
  labelled with the blocks that answer them, mostly worded unlike the notes. Measured with
  `npm run bench:relevance` (`bench/results/search-relevance-local-2026-12-08.json`): recall@5 1.0,
  recall@1 0.875, MRR@5 0.94. The fixture is small and written for this project: a check that the
  model and the chunking work, not a general benchmark.
- **No new dependencies.**

## D59. M7's pull requests, a large note measured, lazy routes, and a bundle budget without a tool

- **Date:** 2026-12-08
- **Context:** M7 boxes 1 to 3: measure a 10,000-block note, split the bundle so the editor, the
  board and search load lazily, and enforce a bundle budget in CI.
- **Pull requests:** `m7/perf` (boxes 1 to 3), `m7/sync` (boxes 4 and 5: the N-client latency
  benchmark and the per-connection rate limit), `m7/a11y` (boxes 6 to 8: axe everywhere, the
  keyboard and screen-reader checklist with reduced motion, the README results table, and the
  acceptance). Box 7's NVDA pass needs Jagrat.
- **The large note** (`lib/test-hook/large-note.ts`): seeded prose, a heading every 25 blocks and a
  three-item list every 40, written into the note's Y.Doc in transactions of 100 blocks, as the
  editor's binding lays it out (a unit test checks that the chunker reads it as that many blocks).
  The test hook's `seedLargeNote` stores it in IndexedDB like any note. `npm run bench:large-note`
  (`bench/large-note.ts`) opens it in a fresh page five times per size on a local-only build and
  records two numbers: **open**, from navigation start to the editor holding the whole note,
  editable, after the next paint (a MutationObserver waits for the end marker, then a frame and a
  task); and **keystroke to paint**, from each `keydown` event's time stamp to the paint after it,
  46 keys typed 60 ms apart in the middle of the note. Page-side timing rather than Playwright
  tracing: a trace adds its own overhead, and these two timestamps are the definitions.
- **Results** (`bench/results/large-note-local-2026-12-08.json`, Edge 158 headless, i5-10310U,
  16 GB, after the split below):

  | Blocks | Open, median (p95)  | Keystroke to paint, median (p95) |
  | ------ | ------------------- | -------------------------------- |
  | 1,000  | 681 ms (845 ms)     | 18.2 ms (23.3 ms)                |
  | 10,000 | 2,559 ms (2,849 ms) | 88.8 ms (134.7 ms)               |

  The 1,000-block note is within both targets. The 10,000-block note misses both (ARCHITECTURE: open
  under 1.5 s, keystroke p95 under 50 ms), by about 1.7 times and 2.7 times. Five runs is few for a
  p95 of the open time: with five samples it is the slowest run. Before the split, the same
  benchmark gave 896 ms and 2,792 ms open medians; runs vary by a few hundred milliseconds on this
  laptop, so the split isn't claimed as an open-time gain.

- **Why 10,000 blocks is slow, and what was tried:** a CPU profile of one keystroke in the 10k
  note spends about 25 ms in script (y-prosemirror diffing the fragment, ProseMirror's view update,
  TipTap's selectors) and the rest in style, layout and paint over one very tall editable element.
  `content-visibility: auto` on the blocks made it worse (the browser checked 10,000 elements'
  intersections on every frame, 3.2 s in one profile); `contain: content` changed nothing
  measurable. Both were reverted. ProseMirror renders the whole document into one contenteditable,
  so the editor can't be virtualised the way a list can; getting under the targets would mean
  paging the note into several editors or a different editor, which is not worth it for notes this
  long. The targets stay in ARCHITECTURE as targets; the README reports the misses.
- **No list virtualisation:** the measured problem is the one long editable document. A sidebar or
  a board column with hundreds of entries wasn't measured; it stays unvirtualised until a
  measurement shows a need (virtualising would also hide off-screen entries from find-in-page).
- **Lazy routes:** the note and board routes use TanStack Router's `lazyRouteComponent`, so the
  editor (TipTap, ProseMirror, y-prosemirror) and the board (drag and drop) are separate chunks,
  fetched when a note or board first opens; the router waits for the chunk before the view
  transition. The note's version preview moved to its own file, so a board no longer pulls in the
  editor for its history. The service worker precaches every chunk, so later and offline visits
  load them from the device. The search worker was already its own chunk (D56). Component tests
  that render the app import both routes first (`test/lazy-routes.ts`): a cold import of the editor
  in jsdom can take longer than Testing Library's one-second wait.
- **Providers connect only for open docs:** the local store now syncs a doc only once an open asks
  for it. The search indexer opens notes with `{ sync: false }`, so indexing a workspace no longer
  connects every note to the server for a moment; a note open in the editor syncs as before.
- **Bundle budget, and no bundle-size dependency:** neither `size-limit` nor
  `rollup-plugin-visualizer`. The budget that matters is what the first load downloads: the entry
  script and everything index.html preloads or it imports statically. `scripts/check-bundle.mjs`
  (already run by `npm run check` after the build, for the test hook) now reads index.html, follows
  static imports through the built chunks, gzips them with Node's zlib, and fails over budget. It
  also measures what the note editor, the board and the search worker each add. A tool would add a
  dependency tree (size-limit brings its own bundler plugins) to measure something else, or only
  draw a picture. Budgets in gzipped kB: initial JS 200 (ARCHITECTURE's target), initial CSS 12,
  note editor 160, board 22, search worker 18: the last four about 10% above their size today, so
  a real regression fails CI and noise doesn't. `node scripts/check-bundle.mjs --save` writes the
  sizes to `bench/results/bundle-size-<date>.json`.
- **Sizes** (`bench/results/bundle-size-2026-12-08.json`): initial JS 180.7 kB (one chunk of
  337 kB before the split), initial CSS 9.7 kB; the note editor adds 146.9 kB, the board 18.7 kB,
  the search worker 14.7 kB (its model and WebAssembly, about 20 MB, only when search first runs).
- **No new dependencies.**

## D60. Sync latency with N clients, and a message rate limit per socket

- **Date:** 2026-12-08
- **Context:** M7 boxes 4 and 5: a sync latency benchmark with N clients (local now, deployed after
  M8), and a per-connection message rate limit on the sync server.
- **Benchmark** (`npm run bench:sync-fanout`, `bench/sync-fanout.ts`): N clients (2, 10, 25 and 50) on one document through a real sync server on localhost, with the server's default rate
  limit. Two scenarios per N: **sequential**, one edit at a time by each client in turn, timed to
  each other client applying it and to the last of them; **concurrent**, every client making 5
  edits a second for 5 s at once, timed per edit and receiver. An edit is one `Y.Array` push, so
  this measures the sync protocol, the server and Yjs, not the editor. Server and clients share one
  Node thread: a sample includes other clients applying the same update, so at large N the numbers
  are an upper bound for clients on separate machines. The two-client benchmark from M2
  (`bench:sync-latency`) stays as it is.
- **Results** (`bench/results/sync-fanout-local-2026-12-08.json`): Node 24, i5-10310U, 16 GB:

  | Clients | Sequential, to each: p50 / p95 | Sequential, to all: p95 | Concurrent: edits/s, p50 / p95 |
  | ------- | ------------------------------ | ----------------------- | ------------------------------ |
  | 2       | 1.86 / 5.11 ms                 | 5.11 ms                 | 10/s, 2.40 / 5.77 ms           |
  | 10      | 1.79 / 3.70 ms                 | 4.13 ms                 | 50/s, 4.06 / 7.05 ms           |
  | 25      | 4.02 / 7.74 ms                 | 9.15 ms                 | 125/s, 9.35 / 22.0 ms          |
  | 50      | 5.29 / 9.78 ms                 | 12.3 ms                 | 250/s, 22.8 / 88.9 ms          |

  Everything is under ARCHITECTURE's localhost target (remote edit visible, p95 under 100 ms). The
  growth at 50 clients editing at once is mostly the shared thread: 250 edits a second, each
  applied by 49 clients and the server in one process, is about 12,000 Yjs applies a second. The
  rate limit closed no socket in any run (each client sends 5 messages a second).

- **Rate limit:** a token bucket per WebSocket (`message-rate-limit.ts`): 100 messages a second on
  average, bursts of 300 (`SYNC_MESSAGES_PER_SECOND`, `SYNC_MESSAGE_BURST`). Per socket, not per
  document, because one socket carries every document a browser has open (D35): opening more
  documents doesn't buy more messages. Fast typing sends about 30 messages a second (an update and
  a cursor move per key); a burst of 300 covers a reconnect that resyncs many open documents at
  once. Hocuspocus's `beforeHandleMessage` hook takes a token for each message on an authenticated
  document connection; messages before authentication are already bounded by Hocuspocus's
  unauthenticated queue limits and by the 4 MiB message cap (D34).
- **Over the limit, the socket is closed** with code 4429 ("rate limited"), every document on it,
  and the message that went over is not applied (the hook throws, which also empties that
  connection's queue; Hocuspocus writes the thrown error to its console, without document content).
  Dropping messages and keeping the socket would be worse: a Yjs update that depends on a dropped
  one waits on the server until the next resync, so the client would look synced while the server
  lacked its edits. After a close the provider reconnects after its backoff (one second, then
  doubling) and the sync handshake sends whatever the server lacks, in one message: nothing is
  lost. `socket-rate-limit.test.ts` checks this against a real server: 200 edits at once against
  a 20-message limit close the flooding socket with 4429, the other client on the document stays
  connected, and every edit reaches it after the reconnect. Unit tests cover the bucket (burst,
  refill, a cap at the burst, a steady sender at 91 a second never refused, forgetting refilled
  buckets). The web client needs no change: it treats 4429 like any other drop and reconnects. The whole e2e
  suite ran against a sync server with the default limit and logged no rate-limited close.
- **One instance:** the buckets live in memory, like the account rate limits (ARCHITECTURE open
  question 6); several sync instances would each count their own sockets, which is still per
  socket, since a socket lives on one instance.
- **No new dependencies.**

## D61. The accessibility audit: axe in every state, both themes, and a manual checklist

- **Date:** 2026-12-08
- **Context:** M7 boxes 6 to 8: axe on every route, dialog and state with zero violations, enforced
  in e2e; a keyboard and screen-reader checklist with reduced motion; the README results table.
- **One spec, every state** (`e2e/tests/a11y.spec.ts`): rather than an axe line in each feature's
  spec, one spec walks through 26 states. It covers the public pages, the account pages and a sign-in
  error, the empty workspace, a note with its toolbar, history (dialog, previews, restore
  confirmation), the search palette (starting, and with a result selected), the board (empty, with
  cards, a card picked up with the keyboard, a card being edited), the share dialog with and
  without a link, and a guest's read-only note. Each is checked in the light and the dark theme.
  Rules: WCAG 2.0, 2.1 and 2.2 A and AA tags. Checks are soft, so one run reports every state. The
  single-route axe check in `notes.spec.ts` (M1) is folded in.
- **Settling before axe:** reduced motion is emulated and the spec waits two frames after
  switching the colour scheme. The first run reported contrast failures that mixed the dark
  theme's text with the light theme's background: Chrome reports a colour transition's old value
  until the next frame, even at 0.01 ms. That was the check, not the page.
- **Found and fixed:** the account button (label "Account: <name>") showed the avatar's initials
  as text, so its visible text ("AO Ada Owner") wasn't part of its name (WCAG 2.5.3, axe
  `label-content-name-mismatch`). The initials are now CSS generated content of the decorative
  avatar (`content: attr(data-initials)`), checked first in a scratch page against axe: removing
  the label would pass too, but jsdom joins the spans without a space, which is why the label is
  there (M4). Nothing else failed.
- **Reduced motion** was already in `styles.css` (D28): every transition and animation lasts
  0.01 ms, and view transitions don't animate. A test now checks a button's transition (150 ms,
  then none) and animation durations under the media query.
- **Manual pass:** `docs/A11Y.md` lists what the tests check and a manual checklist. The keyboard
  items that tests cover are ticked with the test that covers them. Focus visibility, focus return
  for two dialogs, and every NVDA item are left for a person. PLAN box 7 stays open until Jagrat
  does the NVDA pass.
- **README results table:** every row cites a file in `bench/results/` or, for axe, the spec. Rows
  still unmeasured say so. The deployed sync latency waits for M8.
- **No new dependencies** (`@axe-core/playwright` 4.14.0 has been in e2e since M1).

## D62. The sync server on Fly.io: one machine in Ashburn, Neon for data, its own name under jagratarora.com

- **Date:** 2026-12-09
- **Context:** M8 boxes 2 to 5: build and run the Dockerfile, deploy the sync server, connect the
  web app to it, and give it a domain. Jagrat chose Fly.io and approved the deploy (2026-12-09).
- **Host:** Fly.io app `knitpad-sync` in Jagrat's `personal` organisation (displayed as "Jagrat
  Arora"), set up with `flyctl` 0.5.29 following Fly's agent guide (fly.io/agent-ready.md). Fly
  runs the Docker image as is, keeps WebSockets open, and has a region next to the database.
  Railway was the alternative in D19; nothing here needed it.
- **Costs, as Fly's guide stated them on 2026-12-09:** sign-up is free, with $1 of starter
  credit for up to 7 days and no card. Without a card, every machine stops 5 minutes after it
  starts (it restarts on the next request) and an organisation may have at most 3 machines. With
  a card, the free plan includes $5 of usage a month and the 5-minute stop goes away. A demo that
  must stay up needs the card. This machine's price wasn't measured; Fly's dashboard shows usage.
- **Image:** `apps/sync/Dockerfile` from M0 built and ran unchanged. A local run in production
  mode answered `/health`. `fly deploy --local-only` builds on this PC's Docker, so no remote
  builder machine counts against the limit.
- **One machine, `iad`:** Ashburn, about as close to Neon's AWS us-east-2 (Ohio) as Chicago, and
  Fly's largest region. Exactly one machine (`--ha=false`). Hocuspocus keeps open documents,
  presence and the rate-limit buckets (D60) in memory, so two machines would split the people on
  one document between two servers. Several machines would need a shared pub/sub (Hocuspocus's
  Redis extension), which a portfolio demo doesn't need.
- **Auto-stop:** `auto_stop_machines = "stop"` with no minimum. The machine stops when no one is
  connected and starts on the next request. Fly counts an open WebSocket as a connection, so a
  session in progress keeps it running. The first connect after idle waits for the machine to start
  and for Neon to wake (D30). Clients already retry, so this costs a slower first sync. Shutdown
  uses SIGTERM with 30 s grace: `index.ts` flushes pending document stores before exiting.
- **Configuration:** non-secret settings are in `fly.toml` `[env]`:
  - production mode, Postgres storage, Resend mail from `mail.jagratarora.com`;
  - `SYNC_PUBLIC_URL`, `APP_URL` and `ALLOWED_ORIGINS` for `knitpad.jagratarora.com`;
  - `TRUST_PROXY=true`, because Fly's proxy appends the client to X-Forwarded-For.

  Secrets were imported through `fly secrets import` from stdin, never written to a file:
  - `DATABASE_URL`, the Neon pooler URL; its `channel_binding` parameter is dropped by the store,
    D31;
  - `JWT_SECRET`, newly generated rather than the development one;
  - `RESEND_API_KEY`, `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.

- **Domain:** `knitpad-sync.jagratarora.com`, a first-level name under the web app's site. The
  session cookie is SameSite=Lax (D48), so the two must be the same site; `*.fly.dev` wouldn't be.
  Fly issues the certificate once Cloudflare has the A and AAAA records. They must be DNS only
  (not proxied), so Fly can validate and the WebSocket goes straight to Fly.
- **The web app:** `VITE_SYNC_URL=wss://knitpad-sync.jagratarora.com` is set in Vercel for
  production only, so previews stay local-only (their origin isn't allowed). The CSP's
  `connect-src` adds the host's `https:` (account API) and `wss:` (sync) origins. Production picks
  them up at the first deploy after this change, which waits until the certificate is issued.
- **No new dependencies** in the repo (flyctl is a tool on this PC, like the Vercel CLI).

## D63. Deleting an account: in the app, confirmed by typing the address, documents deleted after they leave memory

- **Date:** 2026-12-09
- **Context:** PLAN M8, account deletion (D52 promised a delete button once sync was live). The
  account tables cascade from `users`, except `workspaces.owner_id`. Documents and versions live in
  the document store, keyed by name, not in the account tables. Hocuspocus keeps open documents in
  memory and stores them again when their last connection closes.
- **Decision:**
  - **Route:** `POST /auth/delete-account` with `{ confirmEmail }`. It needs a session and an
    allowed Origin, like every POST (D48). The typed address must match the account's (after
    trimming and lower-casing), so a stray request, or a session left open on a shared computer,
    can't delete by one click. No password is asked: Google accounts have none.
  - **Rows, in one transaction:**
    - the workspaces the user owns (their memberships and share links cascade);
    - sign-ups waiting under the address;
    - the user (sessions, Google links, password resets, memberships elsewhere and links the user
      made cascade).
  - **Documents:** a new `DocumentStore.deleteWorkspace(id)` deletes every document and version
    named `ws/<id>/…`. It uses a prefix compare (`substr` in SQLite, `starts_with` in Postgres),
    not LIKE, because ids may contain `_`.
  - **Order on the server:**
    1. The workspaces go into a `deleting` set. A store for one of their documents is then dropped.
    2. Every connection to those documents closes, and so do the account's own connections
       elsewhere. They close with code 4403 and the new reason `ACCESS_ENDED_REASON`; the client
       treats it like a revoked link (D50) and stops syncing.
    3. The server waits, at most 5 s, until none of those documents is still loaded, and for stores
       already running.
    4. It deletes the rows.
    5. It takes the ids out of the set, so a workspace published again later under the same id
       stores normally. If a document is still loaded after 5 s, its id stays in the set until the
       server restarts, rather than writing its rows back.
  - **The client:** after deleting, the account store signs out here. A checkbox in the confirmation
    also clears this browser (the existing "clear this device"); otherwise local notes stay, which is
    what local-first means. People the workspaces were shared with keep their local copies and stop
    syncing.
  - **`/privacy`:** names Fly.io as the sync server's host, describes the button, keeps the contact
    form for people who can't sign in, and says Neon's restore history keeps deleted data for its
    short window.
- **Alternatives:**
  - _Delete rows first, then close connections:_ an open document would store itself again when its
    last connection closed and bring the rows back.
  - _Soft delete with a purge job:_ more states to test, and nothing in knitpad needs an undo for a
    deletion the person confirmed by typing.
  - _Asking for the password:_ not possible for Google-only accounts, and the session already proves
    who it is.
- **Consequences:** sync-server code changed, so the Fly app is redeployed by hand after merging
  (D62). The test (`delete-account.test.ts`) runs a real server: it deletes an account while a guest
  is connected, checks the rows, documents and versions are gone and another account's are not,
  then publishes the same workspace id again and checks it stores.

## D64. The production smoke: the real UI against the live site, with a throwaway account

- **Date:** 2026-12-09
- **Context:** PLAN M8 asks for the e2e smoke and convergence specs against the deployed URLs. The
  specs in `e2e/tests` can't run there: they use dev grant tokens and the test hook, which
  production refuses (D32, D44), and they sign up through the dev outbox, which production doesn't
  have.
- **Decision:**
  - **A separate suite:** `e2e/production/` with its own config (`playwright.production.config.ts`).
    It starts nothing locally and uses one worker and no retries, because it measures. Run it with
    `npm run test:production`. `KNITPAD_WEB_URL` and `KNITPAD_SYNC_URL` point it elsewhere (default:
    the live site).
  - **Without an account,** it checks the site's shell, the skip link and the manifest, and the
    sync server's `/health`. `scripts/smoke-web.sh` still checks headers and routes, as after every
    deploy.
  - **With an account** (`KNITPAD_BENCH_EMAIL`, `KNITPAD_BENCH_PASSWORD`), through the real UI:
    1. device A writes a note and publishes the workspace;
    2. device B signs in and opens it;
    3. 40 live edits from A to B are timed and written to
       `bench/results/sync-latency-production-<date>.json`;
    4. both devices go offline, change the same paragraph, reconnect, and must end identical;
    5. A deletes the account in the app (D63), and B is signed out by the server.

    The account is gone at the end, so a run leaves nothing behind.

  - **Where the account comes from:** either signing up on the site with a real inbox, or
    `node apps/sync/src/bench-account.ts` on the server (`fly ssh console`). The second prints a
    confirmed account's address, under the reserved `bench.knitpad.invalid` (RFC 2606, no mail can
    reach it), and a random password, with no email sent. Only someone with shell access to the
    machine, who could read the database anyway, can run it. Creating an account in the production
    database is Jagrat's call each time, not the session's.
- **What latency means here:** the time from the runner telling browser A to insert a marker until
  browser B's editor shows it. Both browsers run on the same PC, so each sample includes two trips
  between the PC and the server in Virginia, plus Playwright's own round trips (a few milliseconds).
  It is not the server's processing time; the localhost benchmarks (D38, D60) measure that.
- **Alternatives:** running the dev-grant specs against production with DEV_AUTH turned on for a
  while (no: production must never accept dev grants, D32); a test-only sign-up route (an
  unauthenticated way to create accounts is a hole by definition).
- **First run (2026-12-09):** Jagrat approved a bench account; it was created with the CLI and used.
  - The two-device test passed against the live site: publish, live sync, convergence after
    offline edits, account deletion, and the other device signed out.
  - Latency, 40 edits: p50 356.7 ms, p95 468.5 ms (min 297.3, max 726.1). Both browsers ran on
    Jagrat's PC in India (i5-10310U, Chromium 158), and the server is in Virginia, so each sample
    crosses that distance twice. The number is mostly distance; a server nearer the users would
    cut it.
  - Two fixes to the spec came out of the run:
    - Each editor draws the other device's caret, with its name, inside the text. The convergence
      check therefore compares the text with `.kp-caret` removed.
    - B opens A's note by its URL, because an account left by a failed run can own several
      workspaces called "My notes". The first run had failed on the caret labels, before its
      delete step; the second run's delete step removed that leftover account and its
      workspaces.
- **Names (2026-12-09):** `--name=<name>` sets the name a bench account shows to others (default
  "Bench"), for the demo video. Names are letters, digits, spaces and `.'-`, 1 to 60 characters,
  starting with a letter or digit. That refuses bidirectional overrides and markup, like the
  sign-up form (D48).

## D65. The demo video is recorded by a script against the live site

- **Decision:** the demo video comes from a Playwright spec, `e2e/demo/demo.spec.ts`
  (`npm run demo:record`), not from a screen recording made by hand.
  - Two browsers, 960 × 1080 each: the owner on the left (signed in with a bench account named with
    `--name`, D64) and a guest on the right who joins through an edit link with no account.
  - Each browser records its own video. The spec writes captions (SRT) as each scene starts, and
    ffmpeg puts the two videos side by side and burns the captions in, giving one 1920 × 1080 mp4.
  - The scenes follow `docs/DEMO-SCRIPT.md`: offline edits and a reload, publish, a named version,
    an edit link, live typing with cursors, both offline on one paragraph, convergence, restore and
    undo, revoke, search online and offline.
  - Setup before the first caption (sign-in, installing the service worker) is cut off; so is the
    end, where the account deletes itself (D63).
- **Why:** every frame is the real app talking to the real server, and each step is checked by an
  assertion before the next, so the video can't show something that didn't happen. It can be
  recorded again after any change, by anyone, in under four minutes. A recording by hand needs two
  machines or profiles, a quiet room and several takes.
- **Voice and music (2026-12-10):** the captions are also read aloud, by a local text-to-speech
  voice (Piper 1.8.0 with the public-domain LJSpeech voice; no text leaves the machine), over a
  quiet music bed generated from sine tones for the purpose, so nothing is licensed. The captions
  live in `e2e/demo/captions.json`; with `KNITPAD_DEMO_NARRATION` (the voice's line lengths) each
  scene lasts until its line is spoken. The voice and music are mixed in after recording, outside
  this repo. Typing speed is set by the script (a delay per key), so it reads as typing, not
  pasting.
- **Hosting:** the mp4 sits in the portfolio site, next to the write-up that embeds it; the README
  and the portfolio card link to it. A 5 MB binary would bloat this repo's history.
- **New tool:** ffmpeg (Gyan.dev build through winget), on the recording machine only. No new npm
  dependency.
- **First takes (2026-12-10):**
  - Take 1 stopped at the search scene: the search model (about 20 MB) was still loading after a
    minute. The spec now loads it before the first caption. Like any first visit, the video's
    browsers download it once; the scene then shows search, not the download.
  - Take 2 stopped in setup: Ctrl+K pressed during a view transition was lost (D51). The spec opens
    search with its button, and tries again until the palette has focus.
  - Take 3 passed, but its start page still read "In development", a line left from before
    launch. That copy was fixed and deployed before the published take.

## D66. The repository is public

- **Date:** 2026-12-10
- **Decision:** `JagratArora1/knitpad` is public, so the portfolio card and the write-up can link to
  the code (Jagrat's call). Hard rule 4 now says so.
- **Checked first:** gitleaks 8.30.1 over all 63 commits found one match, a false positive: the
  sample `Sec-WebSocket-Key` from RFC 6455 in `apps/sync/src/origin.test.ts`. No `.env` file was
  ever committed, and no file contains Jagrat's email address (commits carry it as the author,
  as in his other public repositories).
- **CI stays safe for forks:** the workflow runs on `pull_request`, not `pull_request_target`, so a
  fork's pull request gets no secrets; the preview deploy skips without `VERCEL_TOKEN`.
- **Still private:** the Fly and Vercel secrets, `.env`, and the production database.

## D67. The NVDA pass: NVDA itself, driven by Guidepup, on the live site

- **Date:** 2026-12-10
- **Decision:** the screen-reader item of the accessibility checklist (PLAN M7, `docs/A11Y.md`) is
  checked by NVDA itself, automated with Guidepup, in `e2e/nvda/nvda.spec.ts` (`npm run
test:nvda`). The run is by hand and Windows only: NVDA takes over the keyboard and the speakers.
  - NVDA 2026.3 in Guidepup's portable build (0.2.1-2026.3, pinned by SHA-256 in Guidepup's
    manifest), installed with `npx @guidepup/setup@0.29.3 install nvda`; default settings.
  - Guidepup records what NVDA says around each action. Structure (landmarks, lists, regions) is
    checked through what NVDA announces when focus enters it, as it does for a keyboard user;
    NVDA's browse keys are used for what can't be focused (headings, the view-only notice), and
    keys that NVDA must read (line by line in the editor) are pressed through NVDA.
  - Everything NVDA said is written to `bench/results/nvda-<date>.json` after every action; soft
    expectations let a run finish past a miss.
- **New dev dependencies (e2e):** `@guidepup/guidepup` 0.40.0 (2026-11-01) and
  `@guidepup/playwright` 0.21.0 (2026-10-25), both MIT, under the 14-day rule (0.41.0 was too new).
  `@guidepup/setup` 0.29.3 runs once through `npx --before`.
- **Two adjustments to Guidepup:** NVDA starts once, before the browser opens (next to an open
  browser window it missed Guidepup's 30 s start limit on this machine), and a fixture moves it
  into each page with Guidepup's own `navigateNVDAtoWebContent`.
- **What it is not:** a person listening. It hears exactly what NVDA says, with NVDA's default
  verbosity, in Chromium; it can't judge whether the wording is pleasant to listen to all day,
  and it doesn't cover Firefox, JAWS or Narrator.
- **Found and fixed by the first runs:**
  - "Version restored" was never spoken. NVDA cancels speech when focus moves, and closing the
    dialog moves focus back to the History button; a message set with the close (first run) or on
    the dialog's `close` event (second run, `nvda-2026-12-10-second-run.json`) was cancelled with
    it. The message now appears 500 ms after the close; NVDA then says "History, button, opens
    dialog. Version restored. Undo takes it back."
  - While a card was being moved, NVDA read the card's whole instructions again after every arrow
    key. A lifted card now drops its description; the live region already gives the keys.
