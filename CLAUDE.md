# Print Archive

Print Archive is a self-hosted organizational library for 3D prints, similar to MakerWorld without the social features, and similar to Thingport without the ingest features from third-party websites.

The project will be open source.

## Documentation

Project documentation lives in `docs/`. These files are written for agents and are not loaded automatically: **read the relevant ones before changing that area, and update them in the same change.**

| File                                     | Read it when working on                                                         |
| ---------------------------------------- | ------------------------------------------------------------------------------- |
| [docs/product.md](docs/product.md)       | Features, permissions, validation rules, versioning, what's out of scope        |
| [docs/backend.md](docs/backend.md)       | Code map, data model, API, sessions, file storage, parsing, security            |
| [docs/frontend.md](docs/frontend.md)     | Routes, cached state, pages, 3D viewer, thumbnails, slicer links                |
| [docs/deployment.md](docs/deployment.md) | Docker, environment variables, volumes, migrations, backup and restore          |
| [docs/testing.md](docs/testing.md)       | Test layers, commands, sample files                                             |
| [docs/decisions.md](docs/decisions.md)   | Why things are the way they are, open and parked questions, what has been built |

Each fact belongs in one file. Keep this file short: add detail to `docs/`, not here.

## Audience and Scale

- Built for a single household; open source, but expected deployments are similar in size.
- Up to ~10 concurrent users.
- 5,000–10,000 projects per instance.
- **Hosted on a trusted home LAN** so family can reach the household's favorite prints. It is not designed for exposure to the public internet. This assumption explains several decisions (always-open registration, anonymous browsing and downloads).
- **It is a library, not a tracker.** It stores and organizes prints; it does not track print history, printers, or filament.

## Tech Stack

- **Monorepo:** pnpm workspaces (no Turborepo/Nx)
  - `apps/server`: Node, Express, TypeScript, Zod, Prisma
  - `apps/web`: Vite, React, TypeScript, Shadcn, Tailwind
  - `packages/shared`: Zod schemas and inferred types shared by server and web (request/response validation, form validation)
- **Database:** SQLite (via Prisma)
- **Deployment:** Single Docker container; Express serves the API and the built Vite SPA. Sample `docker-compose.yml` provided.
- **License:** AGPL-3.0-only (`LICENSE`), plus an author attribution term (`NOTICE`)
- **Version:** set only in the root `package.json`; the workspace packages have none. The server (`apps/server/src/version.ts`, for `/api/health` and the startup log) and the web app (`apps/web/src/lib/version.ts`, for the sidebar footer) read it at build time. Releases are tagged `v<version>` (the `/tag` command).

## Core Rules

- **Never commit `samples/`.**
- File paths on disk are built from database IDs, never from user-supplied names.
- File and thumbnail URLs use version record IDs, never version numbers; photo URLs use photo record IDs.
- gcode.3mf files are parsed and discarded, never stored.
- Read endpoints are open to anonymous visitors; writes require login. Only the owner or admin edits a project. Collections are private.
- There is exactly one admin (the first user), and the app has no email.

## Code Conventions

- **TypeScript strict mode** (`strict: true`) in every package. Avoid `any`; use `unknown` and narrow with Zod.
- **ESLint** (typescript-eslint recommended, plus React Hooks rules for `apps/web`) and **Prettier** with default settings (double quotes, semicolons).
- Request/response shapes live in `packages/shared` as Zod schemas; types are inferred from them, never written twice.
