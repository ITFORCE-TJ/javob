#!/bin/sh
# Daily PostgreSQL backup for Javob: custom-format dump, checked, optionally encrypted, kept for
# BACKUP_KEEP_DAYS days, optionally copied off the server (any S3-compatible storage).
#
# Needs: pg_dump/pg_restore 16+, sha256sum; openssl (when BACKUP_PASSPHRASE is set);
# aws CLI (when BACKUP_S3_URL is set); curl (for BACKUP_PING_URL / Telegram alerts).
#
# Environment:
#   PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE   connection (the table owner, e.g. javob)
#   BACKUP_DIR=/backups                          where dumps are written (a mounted volume)
#   BACKUP_KEEP_DAYS=14                          local retention
#   BACKUP_PASSPHRASE=                           encrypt dumps with AES-256 (keep it in a password manager!)
#   BACKUP_S3_URL=                               e.g. s3://javob-backups/staging (off-site copy)
#   BACKUP_S3_ENDPOINT=                          for non-AWS storage, e.g. https://storage.example.com
#   AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY AWS_DEFAULT_REGION   for the S3 upload
#   BACKUP_PING_URL=                             optional "dead man's switch" URL pinged after success
#   ALERT_TELEGRAM_BOT_TOKEN ALERT_TELEGRAM_CHAT_ID   optional: a message when the backup fails
set -eu

BACKUP_DIR="${BACKUP_DIR:-/backups}"
KEEP_DAYS="${BACKUP_KEEP_DAYS:-14}"
: "${PGDATABASE:?set PGDATABASE}"

fail() {
  echo "backup FAILED: $1" >&2
  if [ -n "${ALERT_TELEGRAM_BOT_TOKEN:-}" ] && [ -n "${ALERT_TELEGRAM_CHAT_ID:-}" ] && command -v curl >/dev/null; then
    curl -fsS -m 10 "https://api.telegram.org/bot${ALERT_TELEGRAM_BOT_TOKEN}/sendMessage" \
      --data-urlencode "chat_id=${ALERT_TELEGRAM_CHAT_ID}" \
      --data-urlencode "text=Javob: резервная копия базы не создана: $1" >/dev/null || true
  fi
  exit 1
}

[ -d "$BACKUP_DIR" ] || mkdir -p "$BACKUP_DIR" || fail "cannot create $BACKUP_DIR"
stamp="$(date -u +%Y%m%dT%H%M%SZ)"
base="javob-${PGDATABASE}-${stamp}.dump"
tmp="${BACKUP_DIR}/.${base}.partial"

echo "backup: dumping ${PGDATABASE} to ${BACKUP_DIR}/${base}"
pg_dump --format=custom --compress=6 --no-password --file="$tmp" || fail "pg_dump error"
# A dump that pg_restore cannot list is useless: check before keeping it.
pg_restore --list "$tmp" >/dev/null || fail "dump is unreadable"

if [ -n "${BACKUP_PASSPHRASE:-}" ]; then
  openssl enc -aes-256-cbc -pbkdf2 -iter 200000 -salt -pass env:BACKUP_PASSPHRASE \
    -in "$tmp" -out "${tmp}.enc" || fail "encryption error"
  rm -f "$tmp"
  tmp="${tmp}.enc"
  base="${base}.enc"
fi
mv "$tmp" "${BACKUP_DIR}/${base}"
(cd "$BACKUP_DIR" && sha256sum "$base" >"${base}.sha256")
size="$(du -h "${BACKUP_DIR}/${base}" | cut -f1)"
echo "backup: ok ${base} (${size})"

if [ -n "${BACKUP_S3_URL:-}" ]; then
  endpoint=""
  [ -n "${BACKUP_S3_ENDPOINT:-}" ] && endpoint="--endpoint-url ${BACKUP_S3_ENDPOINT}"
  # shellcheck disable=SC2086
  aws s3 cp $endpoint --only-show-errors "${BACKUP_DIR}/${base}" "${BACKUP_S3_URL%/}/${base}" || fail "upload error"
  # shellcheck disable=SC2086
  aws s3 cp $endpoint --only-show-errors "${BACKUP_DIR}/${base}.sha256" "${BACKUP_S3_URL%/}/${base}.sha256" || fail "upload error"
  echo "backup: copied to ${BACKUP_S3_URL%/}/${base}"
fi

# Local retention: only this script's own files, only in BACKUP_DIR itself.
find "$BACKUP_DIR" -maxdepth 1 -type f -name 'javob-*.dump*' -mtime +"$KEEP_DAYS" -print -delete

if [ -n "${BACKUP_PING_URL:-}" ] && command -v curl >/dev/null; then
  curl -fsS -m 10 "$BACKUP_PING_URL" >/dev/null || echo "backup: ping failed" >&2
fi
