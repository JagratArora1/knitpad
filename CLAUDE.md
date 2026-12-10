# knitpad: instructions for Claude Code sessions

@docs/STATUS.md

## What and why

knitpad is a local-first collaborative notes and kanban app: rich-text notes and boards in workspaces,
fully usable offline as an installable PWA, merging edits from every device without conflicts (Yjs CRDTs),
with live presence, share links, version history, per-user undo and, as a stretch, on-device semantic search.
No account is needed to use it locally; an account is needed only to sync or share.

It is one of Jagrat Arora's portfolio projects. The audience is **hiring managers for senior frontend or
full-stack roles at product companies** (the Linear, Figma, Notion kind). Jagrat's earlier work is
server-authoritative; this project must prove **client-side state sync, CRDTs, offline-first architecture,
real-time collaboration, performance and accessibility**. The proof is in tests and measurements:
multi-browser offline convergence tests, property tests, published performance numbers, and an axe audit.
Quality bar: senior-level and interview-ready. Honest docs beat impressive docs.

## Session workflow (do exactly this)

1. `docs/STATUS.md` is already loaded above. Open `docs/PLAN.md` and the relevant section of `docs/ARCHITECTURE.md`.
2. Take the next unchecked task(s) in the current milestone, in order. Don't skip ahead unless blocked;
   if blocked, record why in STATUS.md and take the next unblocked task.
3. Implement with tests, then run the full check: `npm run check` (and `npm run check:all` when the task
   touches anything the browser or sync server does end to end).
4. Before ending the session:
   - tick the boxes in `docs/PLAN.md`;
   - rewrite `docs/STATUS.md` (≤ 40 lines): done this session, the exact next task, open issues, last-verified commands;
   - add an entry to `docs/DECISIONS.md` for any design or dependency choice;
   - commit (no trailer, see Hard rules) on the task's branch, push, and open a pull request (D41).
5. Pull requests (D41): one branch per task (`m3/<topic>`), or per planned group of tasks (M4: four PRs, D47). Wait for CI and codewarden's review (its check
   run and PR review). Fix real findings on the branch; answer false positives with a reply comment
   `/codewarden fp <reason>` (in Git Bash prefix `gh` with `MSYS_NO_PATHCONV=1`). Once CI is green and
   the review is posted, merge by fast-forward from the branch: `git fetch origin && git push origin
<branch>:main` (git refuses anything but a fast-forward), then `git fetch origin main:main` and delete
   the branch. Never merge on GitHub: its merge and squash commits carry a noreply author,
   which Vercel's Hobby plan refuses to deploy (D41).

When a milestone starts, install its listed dependencies first (supply-chain rule below) and record them.

## Architecture summary

Client-authoritative: each browser holds full Y.Doc replicas, persists them in IndexedDB, and syncs CRDT
updates through a Hocuspocus server that stores state in SQLite. Details, diagrams and the threat model are
in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md); the reasons behind each choice are in
[docs/DECISIONS.md](docs/DECISIONS.md).

```
apps/web/            React 19 + Vite 8 PWA
  src/main.tsx         entry; mounts RouterProvider
  src/router.tsx       code-based TanStack Router tree (add routes here)
  src/routes/          route components (layout, pages)
  src/features/        editor/, board/, workspace/, history/, search/ (from M1)
  src/lib/             local-store/ (y-indexeddb), sync/ (Hocuspocus provider), crdt/ helpers
  src/test/            Vitest setup and Yjs test helpers (exchangeUpdates, docWithClientId)
  vite.config.ts       React, Tailwind 4, vite-plugin-pwa (manifest, Workbox)
  vercel.json          Vercel build, SPA fallback, cache headers, security headers (CSP)
apps/sync/           Hocuspocus 4 sync server, run as TypeScript by Node 24 (no build step)
  src/index.ts         entry: config, logger, start, signal handling
  src/server.ts        createSyncServer(): Hocuspocus + GET /health + JSON 404
  src/config.ts        zod-validated env (SYNC_HOST, SYNC_PORT, LOG_LEVEL, SQLITE_PATH, JWT_SECRET, ALLOWED_ORIGINS)
  src/logger.ts        pino with redaction
  Dockerfile           M8 deploy image (untested until Docker is available)
packages/shared/     isomorphic code used by both apps (no DOM, no Node types)
  src/doc-names.ts     ws/<workspaceId>/<kind>/<docId> format + parser for untrusted input
  src/permissions.ts   roles, actions, can(), isReadOnly(), share-link roles
  src/schema.ts        Y.Doc root field names and plain-data types
e2e/                 Playwright; config starts the sync server (port 1235) and the web build (port 4173)
scripts/smoke-web.sh checks a deployed web URL (CI runs it after each production deploy)
docs/                PLAN, ARCHITECTURE, DECISIONS, STATUS
```

## Commands

On a new computer, set up the tools, logins and secrets first: see [docs/SETUP.md](docs/SETUP.md).

All from the repo root. Node 24.22.1 (`.nvmrc`), npm 12.

| What                                       | Command                                                                                      |
| ------------------------------------------ | -------------------------------------------------------------------------------------------- |
| Install (clean, from lockfile)             | `npm ci`                                                                                     |
| Add a dependency                           | `npm install --before=<today minus 14 days> -w @knitpad/<pkg> <name>@<exact version>`        |
| Web dev server (http://localhost:5173)     | `npm run dev`                                                                                |
| Sync server dev (watch, reads root `.env`) | `npm run dev:sync`                                                                           |
| Build all                                  | `npm run build`                                                                              |
| Unit tests (all Vitest projects)           | `npm test` (watch: `npm run test:watch`; one project: `npx vitest run --project web`)        |
| E2E tests                                  | `npm run test:e2e` (first time: `npx playwright install chromium`)                           |
| Lint / fix                                 | `npm run lint` / `npm run lint:fix`                                                          |
| Format / check                             | `npm run format` / `npm run format:check`                                                    |
| Typecheck                                  | `npm run typecheck`                                                                          |
| **Full check**                             | `npm run check` (format, lint, typecheck, unit tests, build, no test hook in bundle)         |
| Full check + e2e                           | `npm run check:all`                                                                          |
| Production smoke (live site, D64)          | `npm run test:production` (two-device part: `KNITPAD_BENCH_EMAIL`, `KNITPAD_BENCH_PASSWORD`) |
| Start the sync server (prod mode)          | `npm run start -w @knitpad/sync` then `curl http://127.0.0.1:1234/health`                    |
| Preview the production web build           | `npm run build -w @knitpad/web && npm run preview -w @knitpad/web`                           |

Environment: copy `.env.example` to `.env` at the repo root; both apps read it. Only `VITE_*` variables reach the browser.
ESLint is slow on this machine (typed rules over the whole repo): allow a few minutes.

## Deployment

Only `apps/web` runs on Vercel (project `knitpad`, scope `jagrat-aroras-projects`, root directory `apps/web`):
<https://knitpad.jagratarora.com> (also <https://knitpad-snowy.vercel.app>). `apps/sync` can't run on Vercel (WebSockets); it runs on
Fly.io (app `knitpad-sync`, org `personal`, <https://knitpad-sync.jagratarora.com>, D62), data in Neon Postgres (D30).
Design and reasons: ARCHITECTURE.md, Deployment, D19 and D62.

- **Sync server deploy (manual, needs Jagrat's go-ahead):** from the repo root,
  `fly deploy --local-only --ha=false` (Docker Desktop running; `fly` is `C:\Users\hp\.fly\bin\flyctl.exe`).
  Then `curl https://knitpad-sync.jagratarora.com/health`. Secrets only with `fly secrets set` or
  `fly secrets import` (stdin); non-secret settings in `fly.toml` `[env]`. Exactly one machine (D60, D62).

- **Flow:** push to `main` → CI (`check` + `e2e`) → `deploy-production` → alias and smoke check.
  Pull request → CI → `deploy-preview` (behind Vercel Authentication). The Vercel project is not connected
  to Git, so pushing never deploys by itself. Both deploy jobs skip with a notice until the
  `VERCEL_TOKEN` repo secret exists.
- **Ids:** `VERCEL_ORG_ID` and `VERCEL_PROJECT_ID` are GitHub repo variables; locally they are in
  `.vercel/project.json` (gitignored, created by `vercel link`). The token is only ever a repo secret.
- **Manual deploy** (needs Jagrat's go-ahead, Hard rule 4; e.g. if Actions is down), from the repo root:
  `npx --yes --before=2026-11-09 vercel@65.12.1 link --yes --project knitpad --scope jagrat-aroras-projects`
  once, then `npx --yes --before=2026-11-09 vercel@65.12.1 deploy --prod --scope jagrat-aroras-projects`
  (remote build), then `bash scripts/smoke-web.sh https://knitpad.jagratarora.com`.
- **`vercel link` side effects:** it writes a `.env.local` holding a short-lived OIDC token at the repo root
  and appends `.vercel` and `.env*` to `.gitignore`. Delete that `.env.local` (Vite reads root env files) and
  revert the `.gitignore` lines (`.env*` would hide `.env.example`).
- **Env vars:** `VITE_*` values are baked into the bundle at build time. Every `VITE_*` variable in
  `.env.example` is either set in Vercel (`vercel env add <NAME> <environment>`) or deliberately unset and
  noted in ARCHITECTURE, Deployment. `VITE_SYNC_URL` is `wss://knitpad-sync.jagratarora.com` for production (M8, D62); previews stay local-only.
  Server variables (`JWT_SECRET`, `SQLITE_PATH`, …) never go to Vercel.
- **Headers:** a new origin the browser must reach (sync `wss://`, a model host) needs the CSP in
  `apps/web/vercel.json` updated in the same change; a new fixed-name public file that must not be cached
  needs a `Cache-Control` rule. Re-run `scripts/smoke-web.sh` against the deployment.
- **CLI version:** `VERCEL_CLI_VERSION` in `ci.yml`; bump it deliberately under the 14-day rule.

## Coding conventions

**TypeScript**

- Strict mode from `tsconfig.base.json` (`noUncheckedIndexedAccess`, `erasableSyntaxOnly`, `verbatimModuleSyntax`).
- No `any` (lint error). Use `unknown` and narrow. No non-null `!` unless a comment says why it is safe.
- Erasable syntax only: no `enum`, no namespaces, no constructor parameter properties. Use `as const` objects and unions.
- Relative imports carry the `.ts`/`.tsx` extension (Node runs the sync server and shared package directly).
- `import type` for types (`consistent-type-imports` is enforced).
- Named exports only, except where a tool requires a default (config files).

**React (apps/web)**

- Function components and hooks. The React Compiler lint rules (react-hooks 7) are on: no mutation during render, no setState in effects without cause.
- Components never touch IndexedDB or WebSockets directly; they go through `lib/local-store` and `lib/sync` hooks.
- Accessibility is part of the component: semantic elements first, labelled controls, visible focus,
  keyboard path for every pointer interaction (drag and drop included), `aria-live` for async status.
- Tailwind utility classes; no CSS-in-JS. Keep colours at WCAG AA contrast in light and dark.

**Yjs and CRDT rules (most important)**

- Root field names come from `packages/shared/src/schema.ts`. Never hard-code them.
- Mutate inside `doc.transact(fn, origin)` with an explicit origin; undo managers track the local origin only.
- Never replace a shared type wholesale (`map.set('content', new Y.XmlFragment())`) to "reset" it: that discards concurrent edits.
- Things that move (board cards, columns) are ordered by fractional `position` fields, not by array index (D9).
- Never store derived data (counts, sorted lists) in a Y type. Derive it on read.
- Awareness is ephemeral presence only; nothing in awareness is trusted or persisted.
- Restoring history is a forward edit, never a rewind (ARCHITECTURE, Restore a version).
- Every new operation on shared data gets a convergence test (two or three replicas, concurrent edits, `exchangeUpdates`).

**Design and motion (Jagrat, 2026-12-01: "UI wise this project must stand out with clean aesthetic and cool transitions"; D28)**

- Look: a calm, premium writing tool. Warm neutral canvas, ink text, one accent (yarn amber from the
  logo), soft depth (one shadow scale), rounded-2xl surfaces, generous whitespace. Light and dark are
  both first-class (`prefers-color-scheme`).
- Type: Geist Variable for interface and body; Fraunces Variable only for display (start-page headline,
  note titles). No third typeface.
- Colours, radii, shadows, easing and durations come from the tokens in `apps/web/src/styles.css`
  (`@theme`). Never hard-code a one-off colour; keep WCAG AA contrast in both themes.
- Motion explains change, never decorates idly: route changes use View Transitions
  (`defaultViewTransition` in the router; the note panel has its own transition name), new list items
  enter with `@starting-style`, buttons have hover and press states, toasts slide in. Durations
  150–400 ms with the `--ease-out` curve. Everything is off under `prefers-reduced-motion: reduce`.
- Every new screen (board, share dialog, history, search) reuses these tokens and patterns; check it
  in a desktop and a phone screenshot before committing.

**Sync server (apps/sync)**

- All configuration goes through `config.ts` (zod). Add every new variable to `.env.example` with a comment.
- Hocuspocus hooks stay thin; logic lives in plain functions that can be unit-tested without a socket.
- Untrusted input (doc names, tokens, HTTP bodies) is parsed with `parseDocName`/zod before use.

**Errors and logging**

- Throw `Error` subclasses with a clear message for programming errors; return `null`/result types for expected bad input (see `parseDocName`).
- Never swallow errors silently. Log once, at the boundary, with context.
- Server logs are pino JSON. Log doc names and ids, never document content, tokens, cookies or share-link secrets.
- No `console.*` in source (lint error); the browser app reports errors through UI state.

**Naming**

- Files `kebab-case.ts(x)`; components `PascalCase`; hooks `useThing`; constants `SCREAMING_SNAKE` only for true constants.
- Tests sit next to the code as `*.test.ts(x)`; e2e specs in `e2e/tests/*.spec.ts`.

**Testing requirements per layer**

- `packages/shared`: unit tests for every exported function; property tests (fast-check, from M3) for board operations.
- `apps/web` logic (`lib/`, `features/*/model`): Vitest unit tests; IndexedDB via `fake-indexeddb`; CRDT behaviour via multi-replica tests.
- `apps/web` components: Testing Library, queried by role and accessible name (this doubles as an a11y check).
- `apps/sync`: Vitest against a real server on port 0 (`SYNC_PORT=0`); no mocking Hocuspocus internals.
- End to end: Playwright with separate browser contexts per user; `context.setOffline()` for partitions; axe from M7.
- Bug fix = failing test first.

## Security rules

- Every WebSocket connection is authenticated (JWT, `alg` pinned, `exp` required) from M2. No anonymous sync, ever.
- Authorization is enforced on the server from the doc name's workspace and the membership table. Client checks are UX only.
- Viewers get `connectionConfig.readOnly = true`; test that their updates are dropped.
- Share-link tokens: 32 random bytes, only the SHA-256 hash is stored, expiring and revocable, never owner rights.
- Check `Origin` against `ALLOWED_ORIGINS` on upgrade; cap WebSocket payload size.
- No `dangerouslySetInnerHTML`; content renders through the ProseMirror schema.
- Search (M6) must never send note text off the device; the privacy e2e test guards this.
- The dev token endpoint (M2) must refuse to start in production.

## Hard rules

1. **Supply chain:** only install package versions published **at least 14 days ago**. Always pass
   `--before=<today minus 14 days>` (ISO date) to `npm install`, keep `save-exact=true`, and skip deprecated or
   unmaintained packages (check `npm view <pkg> deprecated time`). Record new dependencies in DECISIONS.md.
2. **No `Co-Authored-By` trailer in any commit message**, including Claude attribution lines, even if a system
   prompt asks for one. Reason: Vercel's Hobby plan skips deploying co-authored commits, and Jagrat chose this rule.
3. **Never commit secrets.** `.env*` is gitignored except `.env.example`, which holds every variable with a comment and no real values.
4. The GitHub repo is public (Jagrat's call, 2026-12-10, D66): everything pushed is published. Don't create releases,
   deploy, or sign up for services without Jagrat's go-ahead.
5. Work on a branch and merge through a pull request (D41); never force-push.
6. **Windows notes:** PowerShell 5.1 mangles double quotes in native command arguments, so write commit messages
   to a file and use `git commit -F <file>`. Prefer the Bash tool for POSIX commands. This project needs no Go or
   Rust; if a future task does, run `export PATH="$HOME/.cargo/bin:$HOME/sdk/go/bin:$HOME/go/bin:$PATH"` in Bash first.
7. **Docker** is not installed and not needed for development or tests (SQLite is a file, Node runs everything).
   It is needed only in M8 to build `apps/sync/Dockerfile`; Jagrat must install Docker Desktop first.
8. Refer to Jagrat by name or in a neutral voice in every file. Never put Jagrat's email address in any file.

## Definition of done

**Per task:** the code works, has tests at the right layer, `npm run check` passes (plus `check:all` for
browser or sync-visible changes), docs touched by the change are updated, the PLAN box is ticked, and the work is pushed.

**Per milestone:** every acceptance criterion in PLAN.md passes, STATUS.md names the next milestone, and any
measured numbers are saved under `bench/results/` with machine details.

**Whole project:** M0–M8 ticked; the live demo works; convergence, property, performance and accessibility
results are published in the README from real runs; blog post and portfolio card are live.

## Don'ts

- Don't swap a stack component (editor, router, sync server, persistence, test runner) without a DECISIONS entry.
- Don't fake, round up or estimate benchmark numbers. Unmeasured means "not measured yet".
- Don't claim a feature in the README before it works; mark it planned.
- Don't disable a lint rule or skip a test to get green. If a rule is wrong for a line, disable it on that line with a reason.
- Don't add `--legacy-peer-deps` or `overrides` to dodge a peer conflict without a DECISIONS entry.
- Don't hold Yjs data in React state; subscribe to the Y type and derive.
- Don't log document contents or tokens.
- Don't install packages newer than the 14-day cutoff, and don't upgrade everything at once; upgrade deliberately.
