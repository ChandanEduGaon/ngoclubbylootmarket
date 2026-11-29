#!/usr/bin/env bash
# Build and (re)start ngoclub on the VPS. Run as root from anywhere:
#   bash /var/www/ngoclub/deploy/deploy.sh
# Steps: pull (if git) -> install backend deps -> build frontend -> migrate
#        -> fix permissions -> install/restart systemd unit -> health check.
set -euo pipefail

APP=ngoclub
DOMAIN=lootmarket.store
# Project root = the folder this script lives in, one level up (/var/www/ngoclub).
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

cd "$ROOT"

if [ ! -f server/.env ]; then
  echo "ERROR: $ROOT/server/.env is missing. Copy server/.env.example and fill it in." >&2
  exit 1
fi
if [ ! -f server/.env.db ] && ! grep -q '^DB_NAME=' server/.env; then
  echo "ERROR: no database credentials. Run: newdb $APP   (writes $ROOT/server/.env.db)" >&2
  exit 1
fi

if [ -d .git ]; then
  # Files become owned by www-data below; let root keep using git here.
  git config --global --get-all safe.directory | grep -qxF "$ROOT" \
    || git config --global --add safe.directory "$ROOT"
  echo "==> git pull"
  git pull --ff-only
fi

echo "==> backend dependencies"
(cd server && npm ci --omit=dev)

echo "==> frontend build (client/ -> frontend/)"
(cd client && npm ci && npm run build)
test -f frontend/index.html || { echo "ERROR: build did not produce frontend/index.html" >&2; exit 1; }

echo "==> database migrations"
(cd server && node migrations/migrate.js)

echo "==> permissions"
mkdir -p server/uploads
chown -R www-data:www-data "$ROOT"
find "$ROOT" -path "$ROOT/*/node_modules" -prune -o -type d -print0 | xargs -0 chmod 755
find "$ROOT" -path "$ROOT/*/node_modules" -prune -o -type f -print0 | xargs -0 chmod 644
chmod 755 "$ROOT/deploy/deploy.sh"
chmod 600 server/.env* 2>/dev/null || true

echo "==> systemd service"
if ! cmp -s deploy/$APP.service /etc/systemd/system/$APP.service; then
  install -m 644 deploy/$APP.service /etc/systemd/system/$APP.service
  systemctl daemon-reload
fi
systemctl enable $APP >/dev/null
systemctl restart $APP

echo "==> health check"
for i in $(seq 1 30); do
  if curl -fsS -H "Host: $DOMAIN" http://127.0.0.1/api/health >/dev/null 2>&1; then
    echo "OK: http://$DOMAIN/api/health is up"
    exit 0
  fi
  sleep 1
done
echo "ERROR: health check failed. Check: journalctl -u $APP -n 50 --no-pager" >&2
echo "       and /var/log/nginx/$APP.error.log" >&2
exit 1
