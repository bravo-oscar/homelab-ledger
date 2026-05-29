#!/usr/bin/env bash
set -euo pipefail

APP_DIR=${APP_DIR:-/opt/homelab-ledger}
SERVICE=${SERVICE:-homelab-ledger}

echo "==> Updating Homelab Ledger in ${APP_DIR}"
cd "${APP_DIR}"

echo "==> Pulling latest code"
git pull --ff-only

echo "==> Installing dependencies"
npm ci

echo "==> Building"
npm run build

echo "==> Restarting ${SERVICE}"
systemctl restart "${SERVICE}"

echo "==> Status"
systemctl status "${SERVICE}" --no-pager --lines=12
