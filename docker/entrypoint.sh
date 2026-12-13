#!/bin/sh
# Container entrypoint.
#   serve (default)  apply pending migrations (copying the database first),
#                    then run the server
#   anything else    run that command (e.g. restore-database, reset-admin-password)
set -eu

server=/app/apps/server

if [ "${1:-serve}" = "serve" ]; then
  node "$server/dist/migrate.mjs"
  exec node "$server/dist/index.mjs"
fi

exec "$@"
