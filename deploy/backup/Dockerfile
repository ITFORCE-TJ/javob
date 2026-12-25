# Backup sidecar: pg_dump 16 + aws CLI (off-site copy) + openssl (encryption) + curl (pings/alerts).
FROM postgres:16-alpine
RUN apk add --no-cache aws-cli openssl curl coreutils
COPY --chmod=0755 pg-backup.sh pg-restore-check.sh backup-loop.sh /usr/local/bin/
USER postgres
ENTRYPOINT []
CMD ["backup-loop.sh"]
