#!/bin/sh
# Runs pg-backup.sh every day at BACKUP_AT (UTC, HH:MM, default 21:30 = 02:30 in Dushanbe) and the
# restore test on the 1st of every month. Meant as the command of the `backup` compose service.
set -eu
AT="${BACKUP_AT:-21:30}"
H="${AT%%:*}"
M="${AT##*:}"
H="${H#0}"
M="${M#0}"
here="$(dirname "$0")"

while true; do
  now="$(date -u +%s)"
  target=$(( now - now % 86400 + H * 3600 + M * 60 ))
  [ "$target" -le "$now" ] && target=$(( target + 86400 ))
  echo "backup-loop: next backup in $(( (target - now) / 60 )) min"
  sleep $(( target - now ))
  "$here/pg-backup.sh" || echo "backup-loop: backup failed (see above)" >&2
  if [ "$(date -u +%d)" = "01" ]; then
    "$here/pg-restore-check.sh" || echo "backup-loop: restore check failed" >&2
  fi
done
