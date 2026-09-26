#!/usr/bin/env bash
# Deploys the current branch on the VPS, run as the app user from the repo root:
#   bash deploy/hostinger/deploy.sh            (defaults to main)
#   bash deploy/hostinger/deploy.sh my-branch
# Pulls, installs, backs up and migrates the database, builds, and restarts the three apps.
set -euo pipefail

BRANCH=${1:-main}
cd "$(dirname "$0")/../.."

for app in dashboard dashboard-api mobile-api; do
  [ -f "$app/.env.production" ] || { echo "Missing $app/.env.production (see deploy/hostinger/README.md)"; exit 1; }
  # Next.js lets .env.local override .env.production, so a leftover one would silently win
  [ ! -f "$app/.env.local" ] || { echo "Remove $app/.env.local: the server uses .env.production only"; exit 1; }
done

git fetch origin
git checkout "$BRANCH"
git pull --ff-only origin "$BRANCH"

npm ci

# A database backup before every migration (kept 14 days)
DB_URL=$(grep '^DATABASE_URL=' dashboard-api/.env.production | cut -d= -f2-)
mkdir -p ~/backups
pg_dump "$DB_URL" -Fc -f ~/backups/tamelite-$(date +%Y%m%d-%H%M%S).dump
find ~/backups -name 'tamelite-*.dump' -mtime +14 -delete

NODE_ENV=production npm run db:migrate

npm run build -w dashboard
npm run build -w dashboard-api
npm run build -w mobile-api

pm2 startOrReload deploy/hostinger/ecosystem.config.cjs --update-env
pm2 save

echo "Deployed $(git rev-parse --short HEAD). Check: pm2 status / pm2 logs"
