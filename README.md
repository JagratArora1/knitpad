# knitpad

**Local-first collaborative notes and boards: works fully offline, and every device's edits merge
without conflicts when it reconnects.**

> Status: in development, milestone M0 complete (scaffold, tooling, CI). Features below are **planned**
> unless marked as working. See [docs/PLAN.md](docs/PLAN.md).

**Live:** <https://knitpad.jagratarora.com>. Milestone M1 works there today: rich-text notes saved in your
browser, usable offline as an installable app. It runs local-only because the sync server isn't deployed yet.

## The problem

Most collaborative apps are server-authoritative: the server holds the truth, and the client is a view
that breaks or goes read-only when the network does. knitpad flips that. Each device keeps a full replica
of its documents, edits it instantly, stores it locally, and syncs CRDT updates (Yjs) whenever a connection
exists. Two people can edit the same paragraph on a plane and a train, and both copies converge to the
same document when they land, with no "conflict" dialog and no lost work.

## Key features

| Feature                                                                                                   | Status                                               |
| --------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| Rich-text notes (TipTap / ProseMirror) and kanban boards in workspaces                                    | Notes working (M1); boards planned (M4)              |
| Fully usable offline: installable PWA with IndexedDB persistence                                          | Working (M1), tested offline in Playwright           |
| Conflict-free merging of offline edits on reconnect (Yjs CRDTs)                                           | Sync working (M2); partition proofs in M3            |
| Live collaboration with presence, cursors and avatars                                                     | Working (M2) with a local sync server; hosted in M8  |
| Share links with view or edit permission, enforced on the server                                          | Planned (M4); permission model in M0                 |
| Version history and snapshots with restore; per-user undo and redo                                        | Planned (M5)                                         |
| On-device semantic search with WebGPU (transformers.js, WASM fallback); note text never leaves the device | Planned (M6, stretch)                                |
| No account needed locally; an account only to sync or share                                               | Local use without an account works (M1); accounts M4 |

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
    DB[("SQLite")]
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

| Part                                 | Where                                                                | Status                                             |
| ------------------------------------ | -------------------------------------------------------------------- | -------------------------------------------------- |
| `apps/web` (static Vite PWA)         | Vercel project `knitpad`, <https://knitpad.jagratarora.com>          | Live; local-only (`VITE_SYNC_URL` unset)           |
| `apps/sync` (Hocuspocus, WebSockets) | Fly.io or Railway, with a volume for the SQLite file (decided in M8) | Not deployed; Vercel can't host a WebSocket server |

GitHub Actions deploys the web app only after CI passes: a pull request gets a preview deployment and a
push to `main` a production deployment, each built on the runner with `vercel build` and uploaded with
`vercel deploy --prebuilt`. The Vercel project isn't connected to the Git repo, so nothing deploys twice.
`apps/web/vercel.json` holds the SPA fallback, the service worker cache headers and the security headers
(CSP, referrer, permissions, nosniff). Details: [ARCHITECTURE, Deployment](docs/ARCHITECTURE.md#deployment)
and [D19](docs/DECISIONS.md).

## How it is tested and measured

What exists now (M0):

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

Planned proof (results will be published here only once measured):

- **Convergence under partitions:** Playwright drives 2–3 browser contexts that go offline, edit the same
  document concurrently, reconnect in random order and must end with identical state (M3).
- **Property tests:** fast-check generates random concurrent operations and delivery orders; every run must converge (M3).
- **Performance:** load time for a 10k-block document, keystroke latency, sync latency (p50/p95) and bundle
  size, measured and published with machine details (M2, M7).
- **Accessibility:** axe on every route and dialog plus a documented keyboard and screen-reader pass (M7).

| Metric                                         | Result           |
| ---------------------------------------------- | ---------------- |
| 10k-block doc, open to editable                | not measured yet |
| Remote edit latency p95 (localhost / deployed) | not measured yet |
| Initial JS (gzip)                              | not measured yet |
| axe violations                                 | not measured yet |

## Roadmap

| Milestone | Scope                                                                         |
| --------- | ----------------------------------------------------------------------------- |
| **M0** ✅ | Monorepo, tooling, CI, smoke tests, docs                                      |
| M1        | Local-only editor, IndexedDB persistence, offline PWA                         |
| M2        | Sync server, live collaboration, presence and cursors                         |
| M3        | Offline edits and reconnect; convergence and property tests                   |
| M4        | Workspaces, kanban board, accounts, share links and permissions               |
| M5        | Version history, snapshots, per-user undo                                     |
| M6        | On-device semantic search (WebGPU)                                            |
| M7        | Performance (large docs, lazy loading, bundle budget) and accessibility audit |
| M8        | Sync server deploy, blog post with measured numbers, demo video (web is live) |

Details and acceptance criteria: [docs/PLAN.md](docs/PLAN.md).

## License

[MIT](LICENSE) © 2026 Jagrat Arora
