# eivee/gta6: personal fork

A fork of [fbritoferreira/gta6](https://github.com/fbritoferreira/gta6) that adds one thing: "found"
progress is stored on a server (SQLite) instead of only in one browser, so it follows me between
devices. It runs on Coolify at https://gta6map.ishimura.dev, reachable only over Tailscale.

## What the fork adds

Kept to new files where possible, so upstream merges rarely conflict:

| File                                  | What it does                                                                    |
| ------------------------------------- | ------------------------------------------------------------------------------- |
| `server/`                             | Go server: serves `dist/`, a key-value API on SQLite, and `server update-check` |
| `server/migrations/NNN_*.sql`         | Schema, applied in order at startup                                             |
| `src/sync.ts`, `src/syncPlan.ts`      | Mirrors localStorage to `/api/kv`; does nothing where there is no server        |
| `src/main.tsx` (one line)             | `import "./sync"` first, so the pull finishes before the app reads localStorage |
| `public/sw.js` (one line)             | The service worker never answers `/api/` from its cache                         |
| `Dockerfile`, `.dockerignore`         | Builds the site and the server into one image                                   |
| `.github/workflows/sync-upstream.yml` | Nightly merge of upstream, checks, push                                         |

Upstream's `Pages` and `CLA` workflows are disabled in this repo's Actions settings (not deleted, so
merges stay clean).

## How it stays up to date

1. **00:17 UTC**: `Sync upstream` merges `fbritoferreira/gta6` main into main, runs lint, format,
   tests and the build for the site and `go vet`/`go test` for the server, and pushes only if all
   pass. On a conflict or failure it pushes nothing and opens an issue. It pushes with the
   `SYNC_TOKEN` secret (fine-grained, this repo only, Contents and Workflows write); the built-in
   token can't push upstream's workflow changes. Run it by hand from the Actions tab, with "Run the
   checks" ticked to test without upstream changes.
   The `upstream-base` branch records which upstream commit main is built on. When upstream rewrites
   its history (it uses `git filter-repo`; this happened on 2026-12-10), a merge would conflict
   everywhere, so the workflow instead replays the fork's own commits onto the new upstream and
   force-pushes main. If you fix a sync by hand, point `upstream-base` at the upstream commit you
   built on: `git push --force origin <upstream-sha>:refs/heads/upstream-base`.
2. **03:00 Europe/Berlin**: a Coolify scheduled task runs `server update-check` in the container. If
   main has moved past the deployed commit (`SOURCE_COMMIT`), it calls Coolify's deploy API with a
   deploy-only token. Coolify isn't reachable from GitHub, so it polls instead of using a webhook.

## Data

- One table, `kv`: every localStorage key the site uses (today only `found`), stored as the exact
  string the browser holds, with the time it was written. The newest write wins. A removal is kept as
  `NULL` so it reaches other devices. Because it stores whatever the site saves, upstream can add
  new saved settings without any change here.
- The database is `/data/app.db` on a Coolify volume. Before applying new migrations to an existing
  database, the server copies it to `/data/backups/app-v<old version>-<time>.db`.
- To change the schema, add the next numbered file in `server/migrations/` (`002_what.sql`). It runs
  in a transaction at the next start; `PRAGMA user_version` records how far the database is. A build
  older than the database refuses to start rather than run against a schema it doesn't know.

## Run locally

```sh
docker build -t gta6-map . && docker run --rm -p 8080:8080 -v gta6-data:/data gta6-map
```

`pnpm dev` works as upstream's does; with no server behind it, sync stays off.
