# New machine setup

This lists everything you need to set up again to work on knitpad on a new computer, and what you can skip. The commands are for Windows 11, which this project was set up on; macOS and Linux use the same tools.

## Already set up (lives on GitHub or Vercel)

- **Code, history, docs and CI:** the public repo `JagratArora1/knitpad` on GitHub (D66).
- **Deploy settings:** the `VERCEL_TOKEN` secret and the `VERCEL_ORG_ID` / `VERCEL_PROJECT_ID` variables are stored in the GitHub repo, so pushes to `main` keep deploying the web app without any local setup.
- **The Vercel project:** `knitpad` (scope `jagrat-aroras-projects`, root `apps/web`), with production at https://knitpad.jagratarora.com (also https://knitpad-snowy.vercel.app).
- **Context for Claude:** CLAUDE.md and `docs/` (STATUS, PLAN, ARCHITECTURE, DECISIONS). Claude Code's own memory stays on the old machine, so anything a session needs to know must be in these files.

## 1. Base tools

| Tool                                | Version                      | Windows install                                                  |
| ----------------------------------- | ---------------------------- | ---------------------------------------------------------------- |
| Git for Windows (includes Git Bash) | recent                       | `winget install Git.Git`                                         |
| GitHub CLI                          | 2.x                          | `winget install GitHub.cli`                                      |
| Node.js                             | 24.22.1 (pinned in `.nvmrc`) | the .msi from https://nodejs.org/dist/v24.22.1/, or nvm-windows  |
| npm                                 | 12.2.1 made the lockfile     | `npm install -g npm@12.2.1` (the bundled npm also runs `npm ci`) |
| Claude Code                         | latest                       | the VS Code extension or the CLI, then sign in                   |

The 14-day rule applies to tools as well as packages: install a release that was published at least 14 days ago.

```bash
gh auth login                               # GitHub.com, HTTPS, log in with a browser
gh auth refresh -h github.com -s workflow   # needed to push changes to .github/workflows
gh auth setup-git
git config --global user.name "JagratArora1"
git config --global user.email "<your GitHub email or no-reply address>"
```

## 2. Tools for this project

| Tool                   | When | Install                                                                    |
| ---------------------- | ---- | -------------------------------------------------------------------------- |
| Playwright Chromium    | now  | `npx playwright install chromium` (after `npm ci`), for `npm run test:e2e` |
| Docker Desktop + WSL 2 | M8   | only to build the sync server image; not needed for development            |

## 3. Clone, install and check

```bash
git clone https://github.com/JagratArora1/knitpad.git
cd knitpad
npm ci
npx playwright install chromium
npm run check:all      # format, lint, typecheck, unit tests, build, Playwright: must pass
```

On Windows, after the Playwright tests pass, npm may print "Lifecycle script failed" as the test servers shut down. It's harmless: the exit code is 0.

On Windows, run the tests from a path with an upper-case drive letter (`C:\…`). From `c:\…` (Git Bash's `cd /c/…` gives that), Vitest loads two copies of itself, and every web test that uses a jest-dom matcher fails with "Invalid Chai property". In Git Bash, `cd C:/Users/…` works.

## 4. Local configuration

Run `cp .env.example .env`; the defaults work for local development.

- **Sync server secret:** `JWT_SECRET` is required. Generate one with the command in `.env.example`. In production (M8) it's a long random value stored on the sync host, never in git.
- **`VITE_SYNC_URL`:** stays unset on Vercel until the sync server is hosted (M8), so the web app runs in local-only mode.
- **Accounts locally (M4):** with `VITE_SYNC_URL=ws://localhost:1234` and the sync server running (`npm run dev:sync`), sign up in the app. Account emails stay in the server's outbox: open http://localhost:1234/dev/outbox for the confirmation link. Set `MAIL_TRANSPORT=resend` (with `RESEND_API_KEY` and `MAIL_FROM`) to send real mail instead.
- **Google sign-in locally:** set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`, and add `http://localhost:1234/auth/google/callback` to the OAuth client's authorised redirect URIs in Google Cloud. Production's URI comes with the sync host (M8).

## 5. Docker (only for M8)

1. As admin, run `wsl --install --no-distribution`, then restart.
2. Install Docker Desktop (the original machine used 4.98.0), open it once and accept the terms. Check it with `docker run --rm hello-world`.

## 5a. Fly.io (the sync server, M8, D62)

1. In PowerShell: `iwr https://fly.io/install.ps1 -useb | iex` (installs `flyctl` to `%USERPROFILE%\.fly\bin`).
2. `fly auth login` and approve in the browser (Jagrat's account; the app `knitpad-sync` is in the `personal` organisation).
3. The app's secrets live on Fly (`fly secrets list -a knitpad-sync` shows names only); nothing to copy to a new machine.
4. Deploy from the repo root with Docker Desktop running: `fly deploy --local-only --ha=false`.

## 6. Manual Vercel deploys (optional)

CI deploys after every green push to `main`. A manual deploy needs Jagrat's go-ahead (CLAUDE.md, Hard rule 4); the exact commands are in CLAUDE.md, "Deployment".

- Log in once with `npx --yes vercel@65.12.1 login`.
- `vercel link` writes a `.env.local` file containing a token, and changes `.gitignore`. Delete the file, revert the `.gitignore` change, and never commit `.vercel/`.

If the Vercel token ever expires, create a new one at vercel.com/account/settings/tokens. Then update the secret with `gh secret set VERCEL_TOKEN --repo JagratArora1/knitpad`, and do the same for the other repos.

## 7. Continue building

Open the folder in VS Code (or run `claude` in it) and say "continue". CLAUDE.md loads `docs/STATUS.md` automatically, and the session picks up the next task in `docs/PLAN.md`.
