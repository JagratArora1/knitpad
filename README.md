# knitpad

**Local-first collaborative notes and boards: works fully offline, and every device's edits merge
without conflicts when it reconnects.**

> Status: complete and live. Built: the offline editor, live collaboration, the convergence proofs, kanban boards, accounts and
> share links, version history with per-user undo, on-device search, the performance and accessibility
> work, and the deployment with a production smoke test. See [docs/PLAN.md](docs/PLAN.md).
>
> **Write-up:** [knitpad: a local-first notes app that merges offline edits](https://www.jagratarora.com/blog/knitpad-local-first).

**Live:** <https://knitpad.jagratarora.com>. Notes and boards are saved in your browser and work offline
as an installable app, with no account. Sign up to sync a workspace between devices, edit together live
and share it by link; the sync server runs on Fly.io with its data in Neon Postgres.

**Demo video (2 minutes, with sound):** recorded by a script against the live site, with two browsers side by side;
the voice reads the captions ([how it is made](docs/DEMO-SCRIPT.md)).

[![knitpad demo video: the owner and a guest editing the same note, 2 minutes, with sound](docs/images/demo-video.jpg)](https://www.jagratarora.com/videos/knitpad-demo.mp4)

![A note in knitpad: the notes sidebar, the formatting toolbar and the note "Trip to Lisbon"](docs/images/note.png)

## The problem

Most collaborative apps are server-authoritative: the server holds the truth, and the client is a view
that breaks or goes read-only when the network does. knitpad flips that. Each device keeps a full replica
of its documents, edits it instantly, stores it locally, and syncs CRDT updates (Yjs) whenever a connection
exists. Two people can edit the same paragraph on a plane and a train, and both copies converge to the
same document when they land, with no "conflict" dialog and no lost work.

## Key features

| Feature                                                                                          | Status                                                                                            |
| ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------- |
| Rich-text notes (TipTap / ProseMirror) and kanban boards in workspaces                           | Notes working (M1); boards working (M4), by mouse, touch or keyboard                              |
| Fully usable offline: installable PWA with IndexedDB persistence                                 | Working (M1), tested offline in Playwright                                                        |
| Conflict-free merging of offline edits on reconnect (Yjs CRDTs)                                  | Working (M2, M3); proven by the tests below                                                       |
| Live collaboration with presence, cursors and avatars                                            | Working (M2), live since M8                                                                       |
| Share links with view or edit permission, enforced on the server                                 | Working (M4): expiring, revocable at once, read-only UI for viewers                               |
| Version history and snapshots with restore; per-user undo and redo                               | Working (M5): automatic and named versions, preview, restore that undo takes back; per-user undo  |
| On-device semantic search (ONNX Runtime Web; WebGPU measured); note text never leaves the device | Working (M6): Ctrl/Cmd+K finds notes by meaning and opens the matching block; works offline       |
| No account needed locally; an account only to sync or share                                      | Working (M4): email and password, Google, publish a workspace; delete the account in the app (M8) |

## Architecture

```mermaid
flowchart LR
  subgraph Browser["Each device (browser / installed PWA)"]
    UI["React 19 UI<br/>TipTap editor, kanban board"]
    Y["Y.Doc replicas"]
    IDB[("IndexedDB<br/>y-indexeddb")]
    SW["Service worker<br/>offline app shell"]
    UI <--> Y
    Y <--> IDB
  end
  subgraph Sync["apps/sync (Node 24)"]
    HP["Hocuspocus<br/>Yjs sync + awareness"]
    AU["JWT auth +<br/>permissions"]
    DB[("SQLite (dev)<br/>Postgres on Neon (prod)")]
    HP --> AU
    HP <--> DB
  end
  Y <-- "WebSocket: Yjs updates + presence" --> HP
```

The client is the source of truth for its own edits; the server relays and persists updates but never
resolves conflicts, because CRDTs make conflicts impossible by construction. Full design, data model,
sequence diagrams and threat model: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Tech stack

| Choice                                    | Why                                                                                                                                                                           |
| ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **TypeScript 6** (strict), npm workspaces | One language across client, server and shared schemas; TS 6 because typescript-eslint does not support TS 7 yet ([D2](docs/DECISIONS.md)).                                    |
| **React 19 + Vite 8**                     | Current React with the compiler lint rules; Vite's fast dev loop and Rolldown builds.                                                                                         |
| **TanStack Router**                       | Type-safe routes and search params; code-based tree keeps the route list in one file.                                                                                         |
| **Tailwind CSS 4**                        | Zero-runtime styling, no config file in v4.                                                                                                                                   |
| **TipTap 3 + Yjs**                        | ProseMirror's schema-driven editor with first-class Yjs bindings and collaborative undo.                                                                                      |
| **y-indexeddb**                           | Local persistence of every Y.Doc, so the app works with no server at all.                                                                                                     |
| **vite-plugin-pwa** (Workbox)             | Precached app shell; updates wait for the user instead of reloading mid-edit.                                                                                                 |
| **Hocuspocus 4** (Node)                   | Yjs WebSocket server with hooks for auth, read-only connections and debounced persistence; chosen over Cloudflare Durable Objects to stay portable ([D3](docs/DECISIONS.md)). |
| **SQLite via `node:sqlite`**              | Built into Node 24: no native addon, one file on a volume ([D4](docs/DECISIONS.md)).                                                                                          |
| **jose + zod + pino**                     | JWT verification, validated config and input, structured logs.                                                                                                                |
| **ONNX Runtime Web + Tokenizers.js**      | On-device embeddings in a Web Worker, with a model served from the app's own origin ([D56](docs/DECISIONS.md)).                                                               |
| **Vitest 5, Playwright 1.65, fast-check** | Unit and CRDT tests, multi-browser offline convergence tests, property tests.                                                                                                 |
| **ESLint 10 + Prettier**                  | Typed lint rules, React hooks/compiler rules, JSX accessibility rules.                                                                                                        |

Every choice and its alternatives: [docs/DECISIONS.md](docs/DECISIONS.md).

## Repository layout

```
apps/web/          React PWA (Vite, TipTap, Yjs, y-indexeddb, TanStack Router, Tailwind)
apps/sync/         Hocuspocus sync server (Node 24 runs the TypeScript directly)
packages/shared/   Doc naming, permission model, Y.Doc schema (used by both apps)
e2e/               Playwright end-to-end tests (starts the sync server and the web build)
scripts/           smoke-web.sh: checks a deployed web build (routes, headers, service worker)
docs/              PLAN, ARCHITECTURE, DECISIONS, STATUS
```

## Prerequisites

Setting up a new computer? [docs/SETUP.md](docs/SETUP.md) lists every tool, login and secret to set up again, and what already lives on GitHub and Vercel.

- Node.js **24.22.1** (see `.nvmrc`) with npm (the lockfile was created with npm 12.2.1)
- For end-to-end tests: Playwright's Chromium (`npx playwright install chromium`)
- Docker is **not** needed for development; only to build the deploy image in M8

## Getting started

```bash
git clone https://github.com/JagratArora1/knitpad.git
cd knitpad
npm ci
cp .env.example .env          # optional for now; defaults work locally

npm run dev                   # web app on http://localhost:5173
npm run dev:sync              # sync server on http://127.0.0.1:1234 (GET /health)

npm run check                 # format, lint, typecheck, unit tests, build
npx playwright install chromium
npm run test:e2e              # Playwright smoke tests
```

## Deployment

| Part                                 | Where                                                             | Status                                                              |
| ------------------------------------ | ----------------------------------------------------------------- | ------------------------------------------------------------------- |
| `apps/web` (static Vite PWA)         | Vercel project `knitpad`, <https://knitpad.jagratarora.com>       | Live, syncing with the server below                                 |
| `apps/sync` (Hocuspocus, WebSockets) | Fly.io app `knitpad-sync`, <https://knitpad-sync.jagratarora.com> | Live; one machine, data in Neon Postgres ([D62](docs/DECISIONS.md)) |

GitHub Actions deploys the web app only after CI passes: a pull request gets a preview deployment and a
push to `main` a production deployment, each built on the runner with `vercel build` and uploaded with
`vercel deploy --prebuilt`. The Vercel project isn't connected to the Git repo, so nothing deploys twice.
`apps/web/vercel.json` holds the SPA fallback, the service worker cache headers and the security headers
(CSP, referrer, permissions, nosniff). Details: [ARCHITECTURE, Deployment](docs/ARCHITECTURE.md#deployment)
and [D19](docs/DECISIONS.md).

## How it is tested and measured

What exists now (M0 to M3):

- **Property tests** (Vitest and fast-check, 200 random scenarios each in CI):
  - Raw Yjs: 2 to 4 copies under partitions, reordering and duplicate delivery.
  - Real TipTap editors: random typing, deletes, marks, splits, joins, headings and lists.
  - Every copy must end identical. The editor suite found a real collaboration bug: a remote change
    could reset someone's headings ([D43](docs/DECISIONS.md)).
- **Convergence under partitions** (Playwright):
  - Three browsers edit one note offline with overlapping changes and reconnect in random order. A
    second run kills and restarts the sync server while they are offline.
  - Every copy must end identical.
  - On pull requests that touch sync, storage or the editor, CI runs it 10 times with no retries.
- **Measured on localhost** (from `bench/results/` only):
  - Sync latency: p50 1.578 ms, p95 3.162 ms over 1,000 edits ([D38](docs/DECISIONS.md)).
  - Catch-up after 2,000 missed edits: p50 108 ms, p95 218 ms ([D46](docs/DECISIONS.md)), on a busy
    machine.
  - Search over 10,000 chunks, embedding the query included: p50 70 ms, p95 93 ms, on a laptop
    i5 in Edge ([D57](docs/DECISIONS.md)).
  - On the live deployment, browser to browser: see the results table below (D64).
- **On-device search** (M6, [D56](docs/DECISIONS.md) to [D58](docs/DECISIONS.md)): a small embedding
  model runs in a Web Worker on WebAssembly; only changed blocks are embedded again. A Playwright
  test searches, opens the result at its block, searches again offline, and fails if any request
  carries note text or a query. On a 28-question fixture written for the project, recall@5 is 1.0
  (a sanity check, not a general benchmark).
- **Board property tests** (M4, [D49](docs/DECISIONS.md)): 2 to 4 copies of a board take random
  column and card operations with random partial syncs; every copy must end identical, every card
  shown exactly once, each column in one total order. The keyboard path (pick up, move, drop,
  cancel, each step announced) is tested in components and in Playwright, with a mouse drag.
- **Per-user undo** (M5, [D53](docs/DECISIONS.md)): undo takes back only your own changes, proven
  with two live-synced editors and two board copies. The board property tests also undo and redo at
  random; with Yjs's default undo settings they found cards that vanished from every copy and a
  crash inside Yjs, so the board's undo changes two defaults, each pinned by a test that fails
  without it.
- **Version history** (M5, [D54](docs/DECISIONS.md), [D55](docs/DECISIONS.md)): versions are full
  copies kept on the server (or in the browser for local-only documents) with retention; restoring
  one is a forward edit that syncs like any other and is one undo step. Playwright checks it with
  two browsers, for a note and a board; the board property tests also save and restore versions at
  random and check that a restore reproduces its version exactly.
- **Accounts** (M4, [D48](docs/DECISIONS.md)): sign-up only creates the account when its emailed link
  is used, sessions are HttpOnly cookies stored hashed, Google sign-in uses PKCE and a verified ID
  token, and the server resolves every connection's role from workspace memberships. Tested on the
  server (SQLite, and Postgres on Neon), in components, and end to end in Playwright.
- **Sharing end to end** (M4, [D51](docs/DECISIONS.md)), in Playwright with real accounts:
  - A view-link guest can't change a note: the UI is read-only, and a client that bypasses it gets
    "not applied" back from the server (read off the WebSocket), and nobody else receives the change.
  - An edit-link guest edits live; a revoked link cuts its guest off at once and won't open again.
  - A card two people move to different columns while offline ends up in one column for both.
- **Production smoke** (M8, [D64](docs/DECISIONS.md)): `npm run test:production` checks the live
  site and sync server through the real UI. With a throwaway account, two browsers sync live,
  converge after offline edits, and the account then deletes itself.
- **Security review on every pull request** by [codewarden](https://codewarden.jagratarora.com), an AI
  reviewer built by the same author.

- **CRDT convergence smoke tests** (Vitest): concurrent text inserts at the same position, a card moved
  to two different columns concurrently (ends up in exactly one), and three replicas converging regardless
  of update delivery order.
- **Unit tests** for the shared doc-name parser (including path traversal and malformed input) and the
  permission model, and for the sync server's config validation.
- **Sync server tests** against a real Hocuspocus instance on a random port: `/health`, JSON 404, idempotent shutdown.
- **Component tests** (Testing Library, queried by role) for the app shell and not-found route.
- **Playwright smoke tests** against the production build: shell renders, the skip link is the first tab
  stop, the web app manifest is served, and the sync server reports healthy.
- **CI** runs all of the above on every push and pull request, and deploys the web app only after it passes.

- **Accessibility** (M7, [D61](docs/DECISIONS.md)): axe in 26 states (every route, dialog and
  state, the board's keyboard move included), in light and dark, with zero violations, enforced in
  CI; reduced motion turns every transition and animation off. Focus is visible on every tab stop
  in both themes (tested). The NVDA pass, by NVDA itself driven by Guidepup ([D67](docs/DECISIONS.md)),
  heard every item of the checklist on the live site and found two problems, both fixed: what it
  said is in [docs/A11Y.md](docs/A11Y.md) and `bench/results/nvda-2026-12-10.json`.
- **Performance** (M7, [D59](docs/DECISIONS.md), [D60](docs/DECISIONS.md)): the numbers below, each
  from a file in `bench/results/` with the machine it ran on. The bundle budget fails CI on a
  regression; a per-socket message rate limit guards the sync server.

Results (from `bench/results/` and the e2e suite; "not measured yet" means exactly that):

| Metric                                        | Result                                                                                                                                                                                   |
| --------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 10k-block doc, open to editable (median, p95) | 2.56 s, 2.85 s: misses the 1.5 s target ([result](bench/results/large-note-local-2026-12-08.json), D59)                                                                                  |
| 10k-block doc, keystroke to paint p95         | 134.7 ms: misses the 50 ms target (same file); a 1k-block doc: 23.3 ms                                                                                                                   |
| Remote edit latency p95, localhost            | 5.1 ms with 2 clients; 88.9 ms with 50 clients all editing at once ([result](bench/results/sync-fanout-local-2026-12-08.json), D60)                                                      |
| Remote edit latency p95, deployed             | 468.5 ms (p50 356.7 ms), browser to browser through the server in Virginia from a PC in India, so mostly distance ([result](bench/results/sync-latency-production-2026-12-09.json), D64) |
| Semantic search over 10k chunks, p95          | 93.3 ms including the query embedding; the top-10 scan alone 33.8 ms ([result](bench/results/search-top-k-local-2026-12-08.json), D57)                                                   |
| Initial JS (gzip)                             | 180.7 kB, budget 200 kB, enforced in CI ([result](bench/results/bundle-size-2026-12-08.json))                                                                                            |
| axe violations                                | 0 in 26 states, light and dark, enforced in CI ([spec](e2e/tests/a11y.spec.ts), D61)                                                                                                     |

## Roadmap

| Milestone | Scope                                                                                              |
| --------- | -------------------------------------------------------------------------------------------------- |
| **M0** ✅ | Monorepo, tooling, CI, smoke tests, docs                                                           |
| **M1** ✅ | Local-only editor, IndexedDB persistence, offline PWA                                              |
| **M2** ✅ | Sync server, live collaboration, presence and cursors                                              |
| **M3** ✅ | Offline edits and reconnect; convergence and property tests                                        |
| **M4** ✅ | Workspaces, kanban board, accounts, share links and permissions                                    |
| **M5** ✅ | Version history, snapshots, per-user undo                                                          |
| **M6** ✅ | On-device semantic search (WebGPU measured, WebAssembly chosen)                                    |
| **M7** ✅ | Performance (large docs, lazy loading, bundle budget) and accessibility audit, NVDA pass included  |
| **M8** ✅ | Deployed (Vercel, Fly.io, Neon), production smoke, account deletion, write-up, narrated demo video |

Details and acceptance criteria: [docs/PLAN.md](docs/PLAN.md).

## License

[MIT](LICENSE) © 2026 Jagrat Arora
