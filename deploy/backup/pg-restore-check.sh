#!/bin/sh
# Monthly restore test: restores the newest dump into a scratch database, checks that the main
# tables are there and not empty where they should not be, then drops the scratch database.
# A backup nobody ever restored is only a hope. Same environment as pg-backup.sh.
set -eu
export PGOPTIONS="${PGOPTIONS:--c client_min_messages=warning}"

BACKUP_DIR="${BACKUP_DIR:-/backups}"
CHECK_DB="${RESTORE_CHECK_DB:-javob_restore_check}"
case "$CHECK_DB" in
  "$PGDATABASE" | postgres | template0 | template1) echo "refusing to use $CHECK_DB" >&2; exit 1 ;;
esac

latest="$(ls -1t "$BACKUP_DIR"/javob-*.dump "$BACKUP_DIR"/javob-*.dump.enc 2>/dev/null | head -n 1 || true)"
[ -n "$latest" ] || { echo "restore-check: no dump in $BACKUP_DIR" >&2; exit 1; }
echo "restore-check: using $(basename "$latest")"
(cd "$BACKUP_DIR" && sha256sum -c "$(basename "$latest").sha256" >/dev/null) || { echo "restore-check: checksum mismatch" >&2; exit 1; }

file="$latest"
cleanup() { [ "$file" != "$latest" ] && rm -f "$file"; psql -d postgres -qc "DROP DATABASE IF EXISTS \"$CHECK_DB\"" >/dev/null 2>&1 || true; }
trap cleanup EXIT
case "$latest" in
  *.enc)
    : "${BACKUP_PASSPHRASE:?the newest dump is encrypted: set BACKUP_PASSPHRASE}"
    file="$(mktemp "${BACKUP_DIR}/.restore-check.XXXXXX")"
    openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -pass env:BACKUP_PASSPHRASE -in "$latest" -out "$file"
    ;;
esac

psql -d postgres -qc "DROP DATABASE IF EXISTS \"$CHECK_DB\"" >/dev/null
psql -d postgres -qc "CREATE DATABASE \"$CHECK_DB\"" >/dev/null
pg_restore --no-owner --no-privileges --exit-on-error --dbname="$CHECK_DB" "$file"

tables="$(psql -d "$CHECK_DB" -Atc "SELECT count(*) FROM information_schema.tables WHERE table_schema = 'public'")"
migrations="$(psql -d "$CHECK_DB" -Atc "SELECT count(*) FROM _prisma_migrations WHERE finished_at IS NOT NULL")"
tenants="$(psql -d "$CHECK_DB" -Atc "SELECT count(*) FROM tenants")"
messages="$(psql -d "$CHECK_DB" -Atc "SELECT count(*) FROM messages")"
echo "restore-check: ${tables} tables, ${migrations} migrations, ${tenants} companies, ${messages} messages"
[ "$tables" -ge 19 ] && [ "$migrations" -ge 1 ] || { echo "restore-check: FAILED" >&2; exit 1; }
echo "restore-check: ok"
