# Backup sidecar: pg_dump 16 + aws CLI (off-site copy) + openssl (encryption) + curl (pings/alerts).
FROM postgres:16-alpine
RUN apk add --no-cache aws-cli openssl curl coreutils
COPY --chmod=0755 pg-backup.sh pg-restore-check.sh backup-loop.sh /usr/local/bin/
# The backups volume is mounted here. A new named volume takes the owner of this folder from the
# image; without it the folder is root's and the postgres user cannot write dumps.
RUN mkdir -p /backups && chown postgres:postgres /backups
USER postgres
ENTRYPOINT []
CMD ["backup-loop.sh"]
