#!/usr/bin/env bash
set -euo pipefail

DB_PATH=${HOMELAB_LEDGER_DB:-/var/lib/homelab-ledger/homelab-ledger.sqlite}
BACKUP_DIR=${BACKUP_DIR:-/var/backups/homelab-ledger}
STAMP=$(date +%Y%m%d-%H%M%S)
BASE="${BACKUP_DIR}/homelab-ledger-${STAMP}"

if [[ ! -f "${DB_PATH}" ]]; then
  echo "Database not found: ${DB_PATH}" >&2
  exit 1
fi

mkdir -p "${BACKUP_DIR}"

if command -v sqlite3 >/dev/null 2>&1; then
  sqlite3 "${DB_PATH}" ".backup '${BASE}.sqlite'"
else
  cp "${DB_PATH}" "${BASE}.sqlite"
  [[ -f "${DB_PATH}-wal" ]] && cp "${DB_PATH}-wal" "${BASE}.sqlite-wal"
  [[ -f "${DB_PATH}-shm" ]] && cp "${DB_PATH}-shm" "${BASE}.sqlite-shm"
fi

sha256sum "${BASE}"* > "${BASE}.sha256"
echo "Backup written: ${BASE}.sqlite"
