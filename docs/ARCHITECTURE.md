# Architecture

knitpad is **client-authoritative**. Every device holds a full replica of the documents it has
opened, edits that replica directly, and persists it locally. The sync server relays and stores
CRDT updates but never decides what a document "really" says: any two replicas that have seen the
same set of updates are identical, whatever order the updates arrived in.

Status markers: **(M0)** exists now; **(Mn)** is planned for milestone n (see [PLAN.md](PLAN.md)).

Contents: [Components](#components) · [Data model](#data-model) · [Protocols](#protocols) ·
[Key flows](#key-flows) · [Failure handling](#failure-handling) · [Security](#security-and-threat-model) ·
[Performance targets](#performance-targets) · [Deployment](#deployment) · [Open questions](#open-questions)

## Components

```mermaid
flowchart LR
  subgraph Device["Browser (one per device / tab)"]
    UI["React UI<br/>TipTap editor, board"]
    YD["Y.Doc replicas<br/>(one per open document)"]
    IDB[("IndexedDB<br/>y-indexeddb")]
    SW["Service worker<br/>(Workbox precache)"]
    WK["Search worker<br/>(onnxruntime-web, M6)"]
    UI <--> YD
    YD <--> IDB
    YD -. "text chunks" .-> WK
  end
  subgraph Server["apps/sync (Node 24)"]
    HP["Hocuspocus<br/>sync + awareness"]
    AUTH["onAuthenticate<br/>JWT + permissions"]
    DB[("SQLite<br/>node:sqlite")]
    HP --> AUTH
    HP <--> DB
  end
  YD <-- "WebSocket (Yjs sync protocol)" --> HP
  SW -. "serves app shell offline" .-> UI
```

| Component                     | Lives in                                                       | Responsibility                                                                                                                                                                                                     |
| ----------------------------- | -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| App shell and routes **(M0)** | `apps/web/src/router.tsx`, `routes/`                           | TanStack Router tree, layout, skip link, not-found page. The note editor and the board load lazily, in their own chunks (M7, D59).                                                                                 |
| Local store **(M1)**          | `apps/web/src/lib/local-store/`                                | Open a Y.Doc by name, attach y-indexeddb, expose `whenSynced`, destroy on close. Hides y-indexeddb behind an interface (D8). A doc syncs only once a view asks; the search indexer opens notes without sync (D59). |
| Note editor **(M1)**          | `apps/web/src/features/editor/`                                | TipTap bound to `NOTE_FIELDS.content` via Collaboration; caret and presence from M2; `KeepRemoteBlocks` (D43).                                                                                                     |
| Workspace index **(M1)**      | `apps/web/src/features/workspace/`                             | The workspace Y.Doc listing notes and boards for the sidebar.                                                                                                                                                      |
| Sync client **(M2)**          | `apps/web/src/lib/sync/`                                       | One `HocuspocusProviderWebsocket` shared by all open docs; a `HocuspocusProvider` per doc; token refresh; connection status and unsynced-change count (M3, D39); reconnects at once on `online` (D45).             |
| Board **(M4)**                | `apps/web/src/features/board/`, `packages/shared/src/board.ts` | Board operations and fractional keys over the Y.Doc (shared, unit- and property-tested), and the UI: Pragmatic drag and drop plus our own keyboard path (D49).                                                     |
| History **(M5)**              | `apps/web/src/features/history/`, `apps/sync/src/versions/`    | Snapshots, preview and restore.                                                                                                                                                                                    |
| Search **(M6)**               | `apps/web/src/features/search/`                                | Web Worker that embeds text chunks on-device (onnxruntime-web, D56), keeps them in IndexedDB and ranks by cosine similarity (D57).                                                                                 |
| Shared package **(M0)**       | `packages/shared/src/`                                         | Doc naming (`ws/<workspaceId>/<kind>/<docId>`), roles and actions, Y.Doc field names, plain-data types. Isomorphic: no DOM or Node types.                                                                          |
| Sync server **(M0–M4)**       | `apps/sync/src/`                                               | `config.ts` (zod env), `logger.ts` (pino), `server.ts` (Hocuspocus + HTTP routes), `index.ts` (entry, signals); `auth/` and `store/` (M2); `accounts/` and `db/` (M4, D48). Later: `shares/`, `versions/`.         |
| Accounts **(M4)**             | `apps/sync/src/accounts/`, `apps/web/src/lib/account/`         | Sign-up, sign-in, Google, sessions, publishing workspaces (D48); the web app's account store and the `SyncAccess` that decides which open docs sync.                                                               |
| End-to-end tests **(M0)**     | `e2e/`                                                         | Playwright: starts the sync server and the production web build. M3 adds multi-context offline convergence.                                                                                                        |

## Data model

### Document names (M0)

Every synced Y.Doc has a name `ws/<workspaceId>/<kind>/<docId>` (`packages/shared/src/doc-names.ts`).
Ids match `^[A-Za-z0-9_-]{8,64}$`, so names are safe as SQL keys, IndexedDB names and URL segments.
`kind` is `note`, `board` or `workspace`. The server parses the name on connect to find the workspace
for permission checks; an unparseable name is rejected before any document is loaded.

### Y.Doc layouts (M0 constants, implemented M1–M4)

Field names are in `packages/shared/src/schema.ts`. Renaming one is a migration: bump `SCHEMA_VERSION`.

| Kind        | Root shared types                                                                                                                      |
| ----------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `note`      | `content`: `Y.XmlFragment` (ProseMirror doc via TipTap Collaboration). `meta`: `Y.Map` `{ title, createdAt, schemaVersion }`.          |
| `board`     | `columns`: `Y.Map<columnId, Y.Map{ title, position }>`. `cards`: `Y.Map<cardId, Y.Map{ title, columnId, position, noteId? }>`. `meta`. |
| `workspace` | `docs`: `Y.Map<docId, Y.Map{ kind, title, createdAt, deleted? }>`. `meta`: `{ name, createdAt }`.                                      |

Board order uses fractional-index strings (`position`, `packages/shared/src/fractional-index.ts`),
sorted with the id as tie-breaker. A new key is random inside its gap, so concurrent drops into one gap
almost never collide (D49). A move is one write to `columnId` and `position`, so concurrent moves
converge to one place (D9). A card whose `columnId` no longer exists (column deleted concurrently with
a move into it) is shown at the top of the first column, marked "recovered", rather than dropped.

### Server tables (M2–M5; SQLite in development, Postgres in production)

```sql
-- M2 (created by the document store, D31)
CREATE TABLE documents (name TEXT PRIMARY KEY, state BLOB NOT NULL, updated_at INTEGER NOT NULL);
-- M4, migration 1 (apps/sync/src/db/migrations.ts, D48). Times are ms; *_hash columns hold SHA-256 hex.
CREATE TABLE users (id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, display_name TEXT NOT NULL,
                    password_hash TEXT, created_at INTEGER NOT NULL);           -- every user is verified
CREATE TABLE oauth_accounts (provider TEXT, subject TEXT, user_id TEXT NOT NULL REFERENCES users,
                             created_at INTEGER NOT NULL, PRIMARY KEY (provider, subject));
CREATE TABLE sessions (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users,
                       created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL);
CREATE TABLE pending_signups (token_hash TEXT PRIMARY KEY, email TEXT NOT NULL, display_name TEXT NOT NULL,
                              password_hash TEXT NOT NULL, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL);
CREATE TABLE password_resets (token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users,
                              created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL);
CREATE TABLE workspaces (id TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES users, created_at INTEGER NOT NULL);
CREATE TABLE memberships (workspace_id TEXT NOT NULL REFERENCES workspaces, user_id TEXT NOT NULL REFERENCES users,
                          role TEXT NOT NULL CHECK (role IN ('owner','editor','viewer')), created_at INTEGER NOT NULL,
                          PRIMARY KEY (workspace_id, user_id));
-- M4, migration 2 (D50)
CREATE TABLE share_links (id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL REFERENCES workspaces(id),
                          token_hash TEXT NOT NULL UNIQUE, permission TEXT NOT NULL CHECK (permission IN ('view','edit')),
                          created_by TEXT NOT NULL, created_at INTEGER NOT NULL, expires_at INTEGER, revoked_at INTEGER);
-- M5 (created by the document store, beside documents; D54). state is Y.encodeStateAsUpdate.
CREATE TABLE versions (doc_name TEXT NOT NULL, id TEXT NOT NULL, kind TEXT NOT NULL CHECK (kind IN ('auto','named')),
                       label TEXT, created_at INTEGER NOT NULL, state_hash TEXT NOT NULL, state BLOB NOT NULL,
                       PRIMARY KEY (doc_name, id));
```

Indexes, `ON DELETE CASCADE` and the Postgres types (BIGINT for times) are in the migration. The
proposals are adjusted in the milestone that implements them, with the change recorded.

### Permissions (M0 model, enforced from M2/M4)

`packages/shared/src/permissions.ts`: roles `owner > editor > viewer`, an action table, and
`isReadOnly(role)`. A share link grants `viewer` or `editor`, never `owner`. The client uses the table
to hide controls; the **server** is the only enforcement point: a read-only role gets
`connectionConfig.readOnly = true` in `onAuthenticate`, so Hocuspocus drops its document updates.

### Local data (M1)

One IndexedDB database per Y.Doc name (y-indexeddb's layout), plus the workspace index doc. Local-only
workspaces use the same doc names as synced ones, so "publish to sync" (M4) is just connecting a
provider: the CRDT merge uploads the local history.

Two more databases hold what can be rebuilt from the docs: `knitpad:versions` (local version
history, M5) and `knitpad:search` (the search index, M6). "Sign out and clear this device" deletes
every `ws/…` and `knitpad:…` database.

## Protocols

- **Sync (M2):** the Yjs sync protocol over WebSocket as implemented by Hocuspocus 4: step 1 sends a state
  vector, step 2 replies with the missing updates, then incremental updates flow both ways. Many documents
  share one socket (`HocuspocusProviderWebsocket`).
- **Awareness (M2):** `y-protocols/awareness` carries ephemeral presence: `{ user: { id, name, color }, cursor }`.
  Never persisted. The caret extension renders remote selections.
- **Auth (M2, M4):** the provider sends a token (an async getter) on connect; `onAuthenticate` verifies it
  (HS256, `exp` at most 15 minutes after `iat`). An **account token** (`POST /auth/token`) carries `sub` and
  `name`; the role comes from `memberships` on every connect. A **grant token** names its own `ws` and
  `role`. From a share link it also carries the link's id (`sid`), and the role is the one the link
  grants now, read on every connect (D50). From `/dev/token` it has no `sid` and is honoured only
  with DEV_AUTH (D32, D48).
- **Versions (M5, D54):** Hocuspocus stateless messages on the document's own connection, JSON with a
  request id the reply repeats: `versions/list`, `versions/create {label}` and `versions/get {id}`,
  answered by `versions/list`, `versions/created`, `versions/state` (base64 state, or null) or
  `versions/error` (`read-only`, `not-found`, `limit`, `invalid`, `failed`). The server sends
  `versions/changed` to everyone on the document when its list changes. The connection's role
  applies: anyone on the document can list and read versions; viewers can't name one. Both sides
  parse with zod (`packages/shared/src/versions.ts`).
- **HTTP (M0, M4):** `GET /health` returns `200 {"status":"ok","service":"knitpad-sync","uptimeSeconds":n}`,
  `Cache-Control: no-store`. The account routes (D48), JSON in and out, CORS with credentials for
  ALLOWED_ORIGINS, every POST from an allowed `Origin` with a JSON body: `GET /auth/session`;
  `POST /auth/sign-up`, `/auth/verify-email`, `/auth/sign-in`, `/auth/sign-out`,
  `/auth/password-reset/request`, `/auth/password-reset/confirm`, `/auth/token`; `GET /auth/google/start`
  and `/auth/google/callback` (browser navigations); `POST /workspaces` (publish);
  `POST`/`GET /workspaces/:id/shares`, `POST /workspaces/:id/shares/:shareId/revoke` and
  `POST /shares/redeem` (share links, D50). Development only:
  `POST /dev/token` (DEV_AUTH) and `GET /dev/outbox` (MAIL_TRANSPORT=outbox). Every other path returns
  `404 {"error":"not_found"}`.

## Key flows

### Local edit (M1)

```mermaid
sequenceDiagram
  participant U as User
  participant E as TipTap editor
  participant Y as Y.Doc
  participant I as IndexedDB (y-indexeddb)
  U->>E: types
  E->>Y: ProseMirror transaction -> Yjs transaction (origin: local)
  Y-->>I: update appended (async)
  Y-->>E: no-op (change already applied)
  Note over Y,I: On reload, y-indexeddb replays the stored updates into a fresh Y.Doc before the editor mounts.
```

### Connect, authenticate, sync (M2)

```mermaid
sequenceDiagram
  participant C as Client (provider)
  participant S as Hocuspocus
  participant A as onAuthenticate
  participant D as SQLite
  C->>S: WebSocket upgrade (Origin checked)
  C->>S: Auth message (doc name + JWT)
  S->>A: verify JWT, parseDocName, look up role
  alt invalid token, bad name or no access
    A-->>S: throw
    S-->>C: permission denied, close
  else ok
    A-->>S: context {userId, role}; readOnly if viewer
    S->>D: onLoadDocument (first connection only): fetch state
    S-->>C: sync step 1/2 (missing updates both ways)
    C-->>S: incremental updates (dropped if readOnly)
    S->>D: onStoreDocument (debounced 2s, max 10s)
  end
```

### Offline edits and reconnect (M3)

```mermaid
sequenceDiagram
  participant A as Alice (offline)
  participant S as Sync server
  participant B as Bob (online)
  Note over A: network drops; edits continue into Y.Doc + IndexedDB
  B->>S: edits (applied, broadcast)
  A->>A: edits (local only)
  Note over A: network returns; the client reconnects at once (D45)
  A->>S: sync step 1 (Alice's state vector)
  S-->>A: Bob's updates Alice lacks
  A->>S: Alice's offline updates
  S-->>B: Alice's updates (broadcast)
  Note over A,B: Both replicas now hold the same update set, so they are identical.
```

### What convergence guarantees, and what it doesn't (M3)

**Guaranteed, and tested:**

- **Same updates, same document.** Copies that have received the same set of updates are identical,
  whatever the order, however late, and however often each update arrived. The raw Yjs property tests
  (D42) check this for 2 to 4 copies under partitions, reordering and duplicates, for text, maps and
  arrays, 200 random scenarios per CI run. Re-applying an update changes nothing.
- **Every editor shows the shared document.** After an exchange, every TipTap editor's document is
  identical across copies, for random typing, deletes, marks, splits, joins, headings, lists and
  quotes (D43). These tests found a case where one editor stopped matching its own data (TipTap's
  select-all-and-delete reset firing on a remote change); `KeepRemoteBlocks` fixes it.
- **End to end, through the real app and server.** Three people with overlapping offline edits
  converge in any reconnect order, also when the sync server is killed and restarted from its
  SQLite file while they are offline. Someone opening the note afterwards gets the same document
  from the server (D45; CI runs it 10 times on PRs that touch sync, storage or the editor).
- **Nothing is lost by staying offline.** A client offline through 2,000 remote edits catches up
  when it reconnects. On localhost, with the machine busy, the median was 108 ms (D46,
  `bench/results/`).

**Not guaranteed, by design:**

- **Intent.** Convergence means every copy is the same, not that the result is what each person
  meant:
  - A word one person formats while another deletes it is gone, along with its formatting.
  - Overlapping deletes remove the union of both ranges.
  - Two people typing at the same spot get both texts, one after the other, in a fixed but
    arbitrary order. That order comes from Yjs client IDs and causal history, not from clocks, so
    "the later edit wins" doesn't apply either.
  - Moving text is a delete plus an insert, so an edit someone else makes inside the moved text
    stays with the deleted original and is lost.
  - Concurrent block changes, such as one person making a paragraph a heading while another
    splits it, give a well-formed document that may match neither intent.
- **Single values: last writer wins.** Map keys (a note's title, a card's column and position, D9)
  keep one of the concurrent writes.
- **Positions inside a character.** A position between the two halves of a surrogate pair (inside
  an emoji such as 🧶) is reachable only through the API, not the caret. There Yjs stores U+FFFD
  for the split halves, while the editor keeps them until it re-renders (D43).
- **The last moment before a tab closes.** IndexedDB writes are asynchronous; see Failure handling.
- **The pill's count.** "Offline, N changes not synced" counts Yjs updates (about one per
  keystroke) since the note was opened, not edits a person would count (D39).

### Sign up, publish, sync on another device (M4)

```mermaid
sequenceDiagram
  participant A as Device A (browser)
  participant S as Sync server
  participant M as Mail (Resend)
  participant B as Device B (browser)
  A->>S: POST /auth/sign-up {email, password, name}
  S->>S: hash password (argon2id); store a pending sign-up under the link's SHA-256
  S-->>A: 202 (the same answer if the address already has an account)
  S->>M: confirmation link (APP_URL/verify-email?token=…)
  A->>S: POST /auth/verify-email {token}
  S-->>A: user created, session cookie (HttpOnly, SameSite=Lax)
  A->>S: POST /workspaces {id of this device's workspace}
  S-->>A: 201 owner; the account store adds it, the sync client starts its open docs
  A->>S: POST /auth/token, then WebSocket auth with it: role from memberships
  Note over A,S: The first sync uploads everything written while it was local.
  B->>S: POST /auth/sign-in, GET /auth/session (lists the workspace)
  B->>S: opens the workspace: token, role from memberships, sync step 1/2
```

### Share link (M4, D50)

```mermaid
sequenceDiagram
  participant O as Owner (member who may share)
  participant S as Sync server
  participant G as Guest
  O->>S: POST /workspaces/:id/shares {permission, expiresInDays}
  S-->>O: APP_URL/s/<token>: 32 random bytes, only the SHA-256 stored
  G->>S: the web app at /s/<token> posts it to /shares/redeem
  S->>S: hash, look up, check expiry and revocation
  S-->>G: 15-minute grant token {sub, ws, role: viewer|editor, sid}
  G->>S: WebSocket auth with it: the link's current role is read again (read-only if viewer)
  O->>S: POST /workspaces/:id/shares/:sid/revoke
  S-->>G: closes the guest's document connections ("share link revoked")
  G->>S: redeem again: refused, so the guest's device forgets the grant
```

Tested end to end in `e2e/tests/sharing.spec.ts` (D51): view and edit links, a viewer refused by the
server as well as the UI, live edits through an edit link, and a revoked link that ends access at
once and can't be opened again.

### Per-user undo (M5, D53)

Each person's undo takes back only their own changes. Undo managers track transactions by origin:
the note editor's (y-prosemirror, through TipTap Collaboration) tracks its own binding's edits, and
the board's tracks `LOCAL_ORIGIN` over `columns` and `cards`. Changes from other replicas arrive with
other origins and are never undone, and history lives in memory only, per open doc.

Undo is itself a forward edit that syncs like any other. On a board it puts back what the step
changed (a card's column and position, a title) and brings deleted cards and columns back whole; if
someone changed the same field since, the undo, as the last write, wins. The board's manager departs
from two Yjs defaults that lost cards in the property tests (`ignoreRemoteMapChanges`, and a `clear`
that keeps restorable items in memory); D53 has the cases. Shortcuts: Ctrl or Cmd+Z, Ctrl or
Cmd+Shift+Z and Ctrl+Y, which text fields and dialogs keep for their own undo.

### Versions (M5, D54)

Notes and boards get versions; the workspace index doesn't. A synced document's are on the server:
after each store, an automatic version is saved if the newest automatic one is at least 10 minutes
old, or when the last person leaves, but never for a state already saved (compared by SHA-256), and
retention then thins the automatic ones (open question 2). Anyone with write access can name the
current state. A local-only document's versions follow the same rules in this browser's IndexedDB
(`knitpad:versions`): saved a couple of seconds after edits settle when due, and when the document
is left or the page is hidden. Both sit behind one `VersionSource` interface
(`apps/web/src/lib/versions`). Clearing the device deletes the local ones.

### Restore a version (M5, D55)

Restore is a forward edit, never a rewind: the client loads the version into a scratch Y.Doc that
nothing syncs, and changes the live document into it in one local transaction. That change syncs like
any other edit, other users see it, and the restoring user can undo it in one step.

- **Notes:** the version is read as ProseMirror JSON and set as the editor's content in one editor
  transaction. The Yjs binding writes only the difference into the fragment, and the editor's undo
  (which tracks only the binding, D53) takes it back; capturing stops around it, so it never merges
  with typing. The title is not part of it: titles are renamed in place, outside the editor's undo.
- **Boards:** `restoreBoard` (packages/shared) deletes the columns and cards the version lacks,
  re-creates missing ones under their old ids, and sets only the fields that differ, with the local
  origin, so the board's undo takes it back. Fields it leaves alone keep concurrent edits.
- **UI:** a History button opens a modal dialog: the versions, newest first; naming the current state;
  a read-only preview (a plain TipTap editor for notes, a board summary); and Restore, which asks
  first. Viewers can look but not name or restore.

### Search index (M6, D57)

Everything runs on the device. The main thread turns a note into chunks (its title and each text
block, numbered in document order) and sends them to the search worker 1.5 s after the note's last
change, or in an `indexAll` pass over the workspace. The worker hashes them (model and text), skips a
note whose chunks haven't changed, embeds only text the note didn't have, and stores one IndexedDB
record per note: its chunks and one `Float32Array` of their vectors. A search embeds the query and
ranks every chunk of the workspace by dot product (cosine over unit vectors), from a matrix the worker
keeps in memory until the workspace changes. Notes deleted from the workspace leave the index.

Search starts the first time the Ctrl/Cmd+K palette opens, which downloads the model once; after
that each visit starts it by itself (D58). A result opens the note with `?block=N`; the editor
moves to that text block and lights it. The service worker caches the model and the WebAssembly on
first use, so search works offline.

## Failure handling

| Failure                                     | Behaviour                                                                                                                                                                                                                                          |
| ------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Network drops                               | Editing continues; IndexedDB persists. Status shows "Offline, N changes not synced" (D39). The client reconnects as soon as the browser reports it is online (D45), otherwise with the provider's backoff.                                         |
| Sync server restarts                        | Clients reconnect and re-run sync step 1/2; nothing is lost because both sides keep full state. Pending debounced stores are flushed on graceful shutdown (`server.destroy()`).                                                                    |
| Server crashes before a debounced store     | Up to `maxDebounce` (10 s) of server-side state may be missing, but every client that made those edits still has them and re-sends them on reconnect.                                                                                              |
| IndexedDB unavailable (private mode, quota) | Fall back to in-memory docs with a visible warning (M1). Request `navigator.storage.persist()` on first edit.                                                                                                                                      |
| Tab closed mid-keystroke                    | IndexedDB writes each update asynchronously; an abrupt close or reload within milliseconds of the last keystroke can drop it. A pause before closing loses nothing. Once synced (M2), the server also holds the edits.                             |
| Token expired mid-session                   | The token getter fetches a fresh connect token. If the session is gone (signed out elsewhere, password reset), the app signs out on this device: its docs stop syncing, editing continues locally, and the sidebar offers "Sign in to sync" (D48). |
| Viewer tries to write                       | Server drops the update (read-only connection) and answers it with SyncStatus 0. The UI also makes the editor and board read-only (D50). Checked end to end with a client that bypasses the UI (D51).                                              |
| Corrupt or hostile update                   | Wrap `applyUpdate` on the server in try/catch, close that connection, log the doc name (never the payload). Cap message size with `websocketOptions.maxPayload` (M2).                                                                              |
| Column deleted while a card moves into it   | Card renders in the first column with a "recovered" marker (see Data model).                                                                                                                                                                       |
| Divergent schema versions                   | `meta.schemaVersion` checked on open; older clients open newer docs read-only with an "update the app" banner (M5+).                                                                                                                               |
| Click during a route's view transition      | Lost: while one runs (up to 320 ms), Chromium sends pointer events to the root element (D51). A known limitation of keeping the transitions (D28); keyboard input is unaffected.                                                                   |

## Security and threat model

Assets: document contents, membership and share tokens, user identity. Adversaries: an anonymous
internet client, a user with a view link, a malicious collaborator with edit rights, and a stolen device.

- **Authentication (M2):** every WebSocket connection must present a valid JWT; there is no anonymous sync.
  Short expiry, HS256 secret from the environment, `alg` pinned on verify. Secrets never logged.
- **Accounts (M4, D48):** passwords as argon2id hashes; sessions as opaque tokens in HttpOnly SameSite=Lax
  cookies, stored hashed; sign-up links create the user only when used, so registering another person's
  address first gains nothing; no route says whether an address has an account; reset links end every
  session; Google with PKCE, state and nonce, the ID token verified with jose. POSTs need an allowed
  `Origin` and a JSON body (no cross-site forms), and sign-in and email sending are rate-limited.
- **Authorization (M2/M4):** checked server-side per document on connect, from the doc name's workspace id and
  the membership table. Viewer connections are read-only at the protocol level. Client-side checks are UX only.
- **Share links (M4, D50):** 256-bit random tokens, stored hashed, expiring and revocable; a link never
  grants owner. The link's state is read on every connect, and revoking closes the connections it
  opened at once. What a guest already saw stays on their device.
- **Input validation:** doc names parsed with an allow-list pattern (no path traversal into storage keys);
  env parsed with zod at startup; WebSocket payload size capped.
- **Origin and transport:** `ALLOWED_ORIGINS` checked on upgrade (M2); WSS and HTTPS only in production (M8).
  The web app's CSP (in `apps/web/vercel.json`, **M0**) allows `connect-src 'self'` only; the sync origin
  (`wss://…`) is added when the sync server is deployed (M8). See [Deployment](#deployment).
- **XSS:** TipTap renders through ProseMirror's schema, not raw HTML. No `dangerouslySetInnerHTML`.
  Pasted HTML is parsed by the schema, which drops unknown nodes and attributes. Links get `rel="noopener noreferrer"`.
- **Malicious collaborator:** an editor can write anything into a doc they can edit (that is what edit means),
  including huge updates. Mitigations: payload caps, a message rate limit per socket (M7, D60: 100 a
  second, bursts of 300; over it the socket is closed and the client reconnects and resyncs, losing
  nothing), version history to recover (M5).
  CRDTs do not stop a vandal; history does.
- **Local data:** IndexedDB is not encrypted at rest. A stolen unlocked device exposes local docs. Documented,
  not solved. "Sign out and clear this device" (M4, D50) ends the session on the server, then deletes
  every doc database and the app's localStorage keys.
- **Search privacy (M6):** embeddings are computed in the browser; no note text is sent anywhere for search.
  An e2e test intercepts all requests during indexing and search and fails if any body contains note text.
- **Supply chain:** exact versions, lockfile, 14-day release age rule, `npm audit` reviewed each milestone.

## Performance targets

These are **targets to measure against, not results**. Real numbers go in `bench/results/` and the README
only after they are measured (M7). Record the machine and browser with every number.

| Metric                                                 | Target                                         |
| ------------------------------------------------------ | ---------------------------------------------- |
| Open a 10k-block note from IndexedDB to editable       | < 1.5 s on a mid-range laptop                  |
| Keystroke to paint, 10k-block note, p95                | < 50 ms                                        |
| Remote edit visible on another client, localhost, p95  | < 100 ms                                       |
| Remote edit visible, deployed same-region server, p95  | < 250 ms                                       |
| Initial JS for the app shell (gzip)                    | ≤ 200 kB; editor, board and search load lazily |
| Semantic search top-10 over 10k chunks, after indexing | < 100 ms                                       |
| axe violations on every route and dialog               | 0                                              |

Measured so far (M7, D59; machine details in each file): a 10k-block note opens in 2.56 s (median)
and paints a keystroke in 134.7 ms (p95), so both of its targets are missed; a 1k-block note is
within both (`bench/results/large-note-local-2026-12-08.json`). Initial JS is 180.7 kB gzipped, and
`npm run check` fails the build over budget (`scripts/check-bundle.mjs`). Sync on localhost, one
document: an edit reaches the other client in 5.1 ms (p95) with 2 clients, and in 88.9 ms (p95)
with 50 clients all editing at once (`bench/results/sync-fanout-local-2026-12-08.json`, D60).
Search top-k: D57. axe: 0 violations in 26 states, light and dark, in CI (D61, docs/A11Y.md).

## Deployment

The two apps deploy to different hosts because they have different shapes ([D19](DECISIONS.md)).

| Part                     | Host                                                                                                                      | Status                                                                                                                                     |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `apps/web` (static SPA)  | Vercel Hobby, project `knitpad`, root directory `apps/web`                                                                | **Live (M0)** at <https://knitpad-snowy.vercel.app>, local-only                                                                            |
| `apps/sync` (Hocuspocus) | Fly.io app `knitpad-sync` (org `personal`, region `iad`): the Docker image, one machine; data in Neon Postgres (D30, D62) | **Live (M8)** at <https://knitpad-sync.jagratarora.com> (also <https://knitpad-sync.fly.dev>). Not Vercel: it needs long-lived WebSockets. |

**Pipeline (M0).** `.github/workflows/ci.yml` runs `check` and `e2e`. Only when both pass does a deploy job
run: `deploy-preview` for a pull request (GitHub environment `preview`, URL behind Vercel Authentication)
or `deploy-production` for a push to `main` (environment `production`, the public alias). Each one runs
`vercel pull`, then `vercel build` on the runner (`npm ci` at the repo root, then `vite build` in
`apps/web`), then `vercel deploy --prebuilt`, so the deployed files are built from the commit CI tested.
Production then checks that the alias serves this build's bundle and runs `scripts/smoke-web.sh`.
A small `vercel-token` job skips both deploy jobs with a notice while the `VERCEL_TOKEN` secret is missing.
Production deploys never cancel each other (they queue); a newer push to a pull request cancels the
older run and its preview. The Vercel project is not connected to the Git repo and `vercel.json` sets
`git.deploymentEnabled: false`, so only Actions deploys.

**Serving rules (`apps/web/vercel.json`).**

- **SPA fallback:** any path whose last segment has no file extension is rewritten to `/index.html`, so
  `/w/<id>/n/<id>` deep links load the app. Paths with an extension are never rewritten: a missing
  `/assets/x.js` is a 404, not HTML served with an immutable cache header. Real files always win, because
  Vercel checks the filesystem before rewrites.
- **Caching:** `/assets/*` (content-hashed by Vite) is `public, max-age=31536000, immutable`. `sw.js`,
  `registerSW.js`, `workbox-*.js` and `manifest.webmanifest` are `max-age=0, must-revalidate`, so a
  service worker update check always sees the current files and the update prompt (D10) can appear.
  `index.html` keeps Vercel's default (`max-age=0, must-revalidate`).
- **Security headers:** CSP `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline';
img-src 'self' data:; connect-src 'self'; worker-src 'self'; manifest-src 'self'; object-src 'none';
base-uri 'self'; form-action 'self'; frame-ancestors 'none'`; `Referrer-Policy: no-referrer` (share-link
  tokens will be in URLs from M4); a `Permissions-Policy` that turns off camera, microphone, geolocation,
  payment, USB and topics; `X-Content-Type-Options: nosniff`; `X-Frame-Options: DENY`;
  `Cross-Origin-Opener-Policy: same-origin`; HSTS.
- **Keep the CSP in step with features:** M2/M8 add the sync origin to `connect-src`; M6 needs
  `'wasm-unsafe-eval'` in `script-src` for WebAssembly (added with D56; the model files are served
  from this origin, so `connect-src` stays `'self'`). The search e2e spec runs under this CSP. Inline styles are allowed because TipTap injects a `<style>` tag by default and
  the collaboration caret sets `style` attributes; inline scripts are not allowed.

**One site for the web app and the sync server (D48).** The session cookie is SameSite=Lax, so the
browser sends it on the app's requests to the sync server only if both are the same site. The sync host
therefore needs a name under jagratarora.com (for example `sync.knitpad.jagratarora.com`), not a
platform name such as `*.fly.dev`; its `SYNC_PUBLIC_URL` must be https, and Google's production redirect
URI is that origin plus `/auth/google/callback`.

**Environment.** `VITE_SYNC_URL` is deliberately **unset** in every Vercel environment, so the build is
local-only and the start page says sync isn't available yet. When the sync server is live (M8), set
`VITE_SYNC_URL=wss://<sync host>` for production in Vercel, add that origin to the CSP `connect-src`, and
add the web origin to the sync server's `ALLOWED_ORIGINS`. `VITE_*` values are baked in at build time, so a
change needs a new deploy.

## Open questions

1. **Accounts: decided (D29, D48).** Email and password plus "Continue with Google", chosen by Jagrat on
   2026-12-01; our own routes on the sync server, argon2id built into Node, Resend for mail (D48).
2. **Snapshot strategy: decided (D54).** Full encoded-state copies per version, with retention: every
   named version, and of the automatic ones the newest, the newest of each hour for a day and of each
   day for 30 days. Yjs snapshots would need `gc: false`, which keeps every live document's deleted
   content forever.
3. **Embedding model: decided (D56).** snowflake-arctic-embed-xs (Apache-2.0, 384 dimensions), int8
   ONNX weights run by onnxruntime-web on WebAssembly, served from this origin. English only.
4. **Drag and drop: decided (D49).** Pragmatic drag and drop for the pointer; our own keyboard path
   with live-region announcements.
5. **Hosting for the sync server (decide in M8).** With Neon Postgres as the production database (D30), the
   host needs no persistent disk, which widens the free options (check WebSocket support, idle sleep and
   current free allowances then, and record them).
6. **Multiple sync instances.** Not needed for a portfolio deployment. If needed, Hocuspocus's Redis extension
   plus Postgres would replace the single SQLite file.
