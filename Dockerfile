# syntax=docker/dockerfile:1

# Print Archive: one container serving the API and the web app.
# Built from source by docker-compose.yml, and by Gitea CI (.gitea/workflows).

ARG NODE_VERSION=26
ARG PNPM_VERSION=12.29.0

FROM node:${NODE_VERSION}-trixie-slim AS base
ARG PNPM_VERSION
RUN npm install --global --no-fund --no-audit pnpm@${PNPM_VERSION}
ENV PNPM_HOME=/pnpm CI=true

# Workspace manifests plus what `prisma generate` (postinstall) needs, so the
# dependency layers are cached until a manifest or the schema changes.
FROM base AS manifests
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/server/package.json apps/server/prisma.config.ts apps/server/
COPY apps/server/prisma apps/server/prisma
COPY apps/server/src/paths.ts apps/server/src/paths.ts
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/
COPY e2e/package.json e2e/

# Build: every dependency, then the web app and the server bundle.
FROM manifests AS build
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --frozen-lockfile
COPY . .
RUN pnpm build

# Production dependencies of the server only (includes the Prisma CLI for
# migrations). Native modules use their prebuilt Linux binaries.
FROM manifests AS prod-deps
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --frozen-lockfile --prod --filter @print-archive/server

FROM node:${NODE_VERSION}-trixie-slim AS runtime
ENV NODE_ENV=production \
    PORT=3000 \
    DATA_DB_DIR=/data/db \
    DATA_FILES_DIR=/data/files \
    DATA_CACHE_DIR=/data/cache
WORKDIR /app

COPY --from=prod-deps /app/node_modules node_modules
COPY --from=prod-deps /app/package.json ./
COPY LICENSE NOTICE ./
COPY --from=prod-deps /app/apps/server/node_modules apps/server/node_modules
COPY --from=prod-deps /app/apps/server/package.json /app/apps/server/prisma.config.ts apps/server/
COPY --from=prod-deps /app/apps/server/src/paths.ts apps/server/src/paths.ts
COPY --from=build /app/apps/server/prisma apps/server/prisma
COPY --from=build /app/apps/server/dist apps/server/dist
COPY --from=build /app/apps/web/dist apps/web/dist

COPY docker/entrypoint.sh /usr/local/bin/print-archive-entrypoint
COPY docker/reset-admin-password docker/restore-database /usr/local/bin/
RUN chmod 755 /usr/local/bin/print-archive-entrypoint \
      /usr/local/bin/reset-admin-password /usr/local/bin/restore-database \
 # Volume mount points, owned by the unprivileged user the app runs as.
 && mkdir -p /data/db /data/files /data/cache \
 && chown -R node:node /data

USER node
VOLUME ["/data/db", "/data/files", "/data/cache"]
EXPOSE 3000

# Server up and database reachable.
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
  CMD ["node", "-e", "fetch(`http://127.0.0.1:${process.env.PORT}/api/health`).then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]

ENTRYPOINT ["print-archive-entrypoint"]
CMD ["serve"]
