# Deployment

`Dockerfile`, `docker-compose.yml`, `docker/`. User-facing instructions are in the [README](../README.md).

## Container and Operations

- **Installation:** clone the repository and run `docker compose up`. The compose file builds the image from source. No public prebuilt images.
- Configured through environment variables (including max upload size).
- HTTPS is out of scope; users put the app behind their own reverse proxy.
- **Behind a reverse proxy** on the Docker host or in another container, set `TRUST_PROXY=uniquelocal` (or the proxy's address). Otherwise every visitor seems to be the proxy, and they share one login rate limit. A proxy on the same machine outside Docker works with the default.
- **Embedding the app in an iframe** on another site (e.g. a home dashboard) is blocked by its Content Security Policy.
- **Logging:** plain, human-readable text to stdout (viewable with `docker logs`); log level set by an environment variable.
- **Health check:** a `GET /api/health` endpoint (server up and database reachable), wired to a Docker `HEALTHCHECK`.
- **Migrations:** the container entrypoint runs `prisma migrate deploy` automatically on startup. When migrations are pending, it copies the SQLite file before applying them, so an upgrade can be rolled back. Copies go in the database volume under `backups/` (e.g., `backups/pre-migrate-<timestamp>.db`), and only the last 5 are kept.
  - Implemented as `dist/migrate.mjs` (`src/scripts/migrate.ts`), which `pnpm start` also runs: it compares `prisma/migrations` with `_prisma_migrations`, copies with `VACUUM INTO` when anything is pending, then runs `prisma migrate deploy` (so the Prisma CLI is a production dependency).
- **Container:** `node:26-trixie-slim`, runs as the unprivileged `node` user. Volumes at `/data/db`, `/data/files` and `/data/cache`. The compose file passes only `LOG_LEVEL`, `MAX_UPLOAD_SIZE_MB`, `COOKIE_SECURE`, `TRUST_PROXY` and `HOST_PORT` through from `.env`, so a development `.env` can't point the container at host paths. Admin commands on the image's `PATH`: `reset-admin-password` and `restore-database <file>`.
- **Restore** (`restore-database`, also `pnpm db:restore`): **stop the app first**. It refuses if a server answers on its own port, which catches a checkout or `docker compose exec` but not `docker compose run` (a separate container); checks that the file is a healthy Print Archive database; copies the current one to `backups/pre-restore-<timestamp>.db` (last 5 kept); deletes all sessions from the backup (so ended logins don't come back; everyone logs in again) and swaps it in. The next start applies any newer migrations.
- **Data folders may live inside a dot directory** (e.g. `~/.print-archive`): file responses pass `dotfiles: "allow"`, since Express's `sendFile` otherwise returns 404 for such paths.
- Separate volumes. Nothing mashed into a single root mount:
  - **Database volume:** SQLite database
  - **Files volume:** uploaded models, their thumbnails, and photos
  - **Cache volume:** temporary data (in-progress uploads under `uploads/`, gcode.3mf files being parsed). Safe to wipe at any time. "Download all" ZIPs are streamed straight to the browser, never built on disk.

- The server serves the built web app only when `NODE_ENV=production`.
- The admin's backup download is staged under `<cache>/backups/` and deleted once sent, or at the next start if the server stopped first.

## Continuous Integration

The workflows in `.gitea/workflows/` are for the maintainer's Gitea instance only; there is no GitHub workflow yet. `build.yml`:

- Pushes to `main`, `v*` tags and pull requests run lint, the format check, type check, Vitest and the build. Playwright is not run.
- Pushes (not pull requests or manual runs) then publish a `linux/amd64` image to the instance's container registry as `<owner>/<repository>`. Every push is tagged `latest`, and a release tag also `<version>` (without the `v`). The build cache is stored there as `:buildcache`.
- Needs the variable `REGISTRY_URL` (the registry is reached over plain HTTP) and the secret `DOCKER_AUTH_TOKEN`.

`test.yml` runs only Vitest, on pushes to `dev` or `test`.

## Database and Admin Commands

For a checkout (run from the repository root):

- `pnpm db:migrate`: create and apply a Prisma migration in development, then regenerate the client (`pnpm db:generate` does only that).
- `pnpm db:deploy`: apply pending migrations without a copy (`pnpm dev` runs it, at startup only: after adding or pulling a migration, restart it).
- `pnpm admin:reset-password` and `pnpm db:restore <file>`: the same as the container's admin commands.

## Environment Variables

Validated in `apps/server/src/config.ts`; empty strings count as unset.

| Variable             | Default        | Notes                                           |
| -------------------- | -------------- | ----------------------------------------------- |
| `PORT`               | `3000`         |                                                 |
| `NODE_ENV`           | `development`  |                                                 |
| `LOG_LEVEL`          | `info`         | `debug`, `info`, `warn`, `error`                |
| `DATA_DB_DIR`        | `./data/db`    | Relative paths resolve from the repository root |
| `DATA_FILES_DIR`     | `./data/files` |                                                 |
| `DATA_CACHE_DIR`     | `./data/cache` |                                                 |
| `MAX_UPLOAD_SIZE_MB` | `1024`         | Per file; 1024 at most                          |
| `COOKIE_SECURE`      | `false`        | Set `true` behind an HTTPS reverse proxy        |
| `TRUST_PROXY`        | `loopback`     | `loopback`, `linklocal`, `uniquelocal`, IPs     |
