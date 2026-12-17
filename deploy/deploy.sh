#!/usr/bin/env bash
# Updates the server to a commit of main and restarts what changed. Run on the server, from the repo:
#   deploy/deploy.sh [commit]        (default: the latest main)
# The GitHub "Deploy" workflow runs this over SSH after CI passes on main.
set -euo pipefail

cd "$(dirname "$0")/.."
COMMIT="${1:-origin/main}"
COMPOSE=(docker compose -f deploy/compose.yml --env-file deploy/.env)

if [ ! -f deploy/.env ]; then
  echo "deploy/.env is missing. Copy deploy/.env.example and fill it in (docs/deploy.md)." >&2
  exit 1
fi

echo "==> Fetching ${COMMIT}"
git fetch --quiet origin main
git checkout --quiet --force --detach "${COMMIT}"
# Errors in Sentry are tagged with the commit they came from.
export SENTRY_RELEASE
SENTRY_RELEASE="$(git rev-parse --short HEAD)"

echo "==> Building images (${SENTRY_RELEASE})"
"${COMPOSE[@]}" build --pull

echo "==> Starting the database and queue"
"${COMPOSE[@]}" up --detach --wait --wait-timeout 120 postgres valkey

echo "==> Applying database migrations"
"${COMPOSE[@]}" run --rm --no-deps api node node_modules/@xyratek/db/dist/migrate.js

echo "==> Starting the apps"
"${COMPOSE[@]}" up --detach --remove-orphans --wait --wait-timeout 300

echo "==> Checking the API"
"${COMPOSE[@]}" exec -T api node -e "fetch('http://127.0.0.1:4000/health/ready').then(async r=>{console.log(await r.text());process.exit(r.ok?0:1)},()=>process.exit(1))"

echo "==> Removing old images"
docker image prune --force --filter "until=168h" >/dev/null

echo "==> Deployed ${SENTRY_RELEASE}"
