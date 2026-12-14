# Print Archive

![Library of Prints in Print Archive](screenshots/library.jpeg)

A self-hosted library for your household's 3D prints. Keep your models and print profiles in one place, and let everyone at home find and download their favorites. Think MakerWorld without the social features.

- Store STL, FCStd, Blender and STEP source files, 3MF print profiles and PDF documents, with version history
- Add your own photos of each print
- Preview models and plates in 3D in the browser
- Add print times and filament usage from a sliced `.gcode.3mf`
- Organize with categories, tags, search and private collections
- Deleted projects go to a trash, where they can be restored
- Anyone on your network can browse and download; an account is needed to add things

It works best with Bambu Studio and OrcaSlicer. It's a library, not a tracker: it doesn't manage printers, filament or print history.

> [!WARNING]
> Print Archive is designed for a trusted home network. Don't expose it to the public internet: registration is open and browsing needs no login.

## Run with Docker

```sh
git clone https://github.com/nraboy/print-archive.git
cd print-archive
docker compose up -d --build
```

Open `http://<your-server>:3000` and register. **The first account becomes the admin.**

To change settings such as the port or the upload size limit, copy `.env.example` to `.env`, edit it, and run `docker compose up -d` again. If you serve the app over HTTPS through a reverse proxy, set `COOKIE_SECURE=true`.

### Upgrade

```sh
git pull
docker compose up -d --build
```

Database changes are applied automatically on startup, after a copy of the database is saved.

### Back up and restore

A full backup is the database plus your model files. Download the database from the admin dashboard, then copy the files out of the container:

```sh
docker compose stop
docker compose cp print-archive:/data/files ./files-backup
docker compose start
```

To restore both:

```sh
docker compose stop
docker compose run --rm -v ./your-backup.db:/restore/backup.db:ro \
  print-archive restore-database /restore/backup.db
docker compose cp ./files-backup/. print-archive:/data/files
docker compose run --rm --user root print-archive chown -R node:node /data/files
docker compose start
```

The admin dashboard's **Export library** button downloads your model files as a ZIP with readable folder and file names. It's for browsing or moving your library elsewhere, and can't be restored into Print Archive.

### Forgot the admin password?

```sh
docker compose exec print-archive reset-admin-password
```

This prints a temporary password. The admin can reset everyone else's password from the Users page.

## Develop

You'll need Node.js 24 or newer and pnpm 12.

```sh
pnpm install
pnpm dev
```

The app runs at http://localhost:5173, with its data in `./data/`. Settings are optional; see `.env.example`.

| Command                   | What it does                                      |
| ------------------------- | ------------------------------------------------- |
| `pnpm dev`                | Run the server and web app with live reload       |
| `pnpm build`              | Build for production                              |
| `pnpm start`              | Run the production build on http://localhost:3000 |
| `pnpm test`               | Run the unit and API tests                        |
| `pnpm e2e`                | Run the browser tests (after `pnpm build`)        |
| `pnpm lint` / `typecheck` | Check the code                                    |
| `pnpm format`             | Format the code                                   |

Before running the browser tests for the first time, install the browser:

```sh
pnpm --filter @print-archive/e2e exec playwright install chromium
```

The code is a pnpm monorepo: an Express and SQLite API (`apps/server`), a React web app (`apps/web`) and the types they share (`packages/shared`). More detail is in [`docs/`](docs/), which is written mainly for coding agents.

## License

Copyright © 2026 Nic Raboy. Licensed under the [GNU Affero General Public License v3.0](LICENSE) (version 3 only), with an author attribution term described in [NOTICE](NOTICE). It comes with no warranty.
