# PostgreSQL backups

Daily dump of the Javob database, checked, optionally encrypted and copied off the server, plus a
monthly restore test. Runs as the `backup` service of `deploy/staging/docker-compose.yml`.

| Script                | What it does                                                                                                                                                                                                                                                                                                 |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `pg-backup.sh`        | `pg_dump --format=custom`, checks the dump with `pg_restore --list`, encrypts it (if `BACKUP_PASSPHRASE`), writes a `.sha256`, uploads to S3-compatible storage (if `BACKUP_S3_URL`), deletes local dumps older than `BACKUP_KEEP_DAYS`, pings `BACKUP_PING_URL`. On failure it can post to a Telegram chat. |
| `pg-restore-check.sh` | Restores the newest dump into a scratch database, checks tables and migrations, drops it.                                                                                                                                                                                                                    |
| `backup-loop.sh`      | Runs the backup every day at `BACKUP_AT` (UTC) and the restore test on the 1st of the month.                                                                                                                                                                                                                 |

## Settings (deploy/staging/.env)

| Variable                                                                     | Default | Meaning                                                                                                                                                                 |
| ---------------------------------------------------------------------------- | ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `BACKUP_AT`                                                                  | `21:30` | Time in UTC (21:30 UTC = 02:30 in Dushanbe).                                                                                                                            |
| `BACKUP_KEEP_DAYS`                                                           | `14`    | Dumps kept on the server.                                                                                                                                               |
| `BACKUP_PASSPHRASE`                                                          | empty   | Encrypts dumps (AES-256). **Without it a dump cannot be restored**: keep it in a password manager, away from the server. Recommended as soon as an off-site copy is on. |
| `BACKUP_S3_URL`                                                              | empty   | Off-site copy, e.g. `s3://javob-backups/staging`. A dump that lives only on the same server is lost with the server.                                                    |
| `BACKUP_S3_ENDPOINT`                                                         | empty   | For non-AWS storage (any S3-compatible provider).                                                                                                                       |
| `BACKUP_S3_ACCESS_KEY_ID`, `BACKUP_S3_SECRET_ACCESS_KEY`, `BACKUP_S3_REGION` | empty   | Keys of a storage user that may only write to that bucket.                                                                                                              |
| `BACKUP_PING_URL`                                                            | empty   | URL of a heartbeat monitor that alerts when no ping came for a day.                                                                                                     |

The owner decides which storage provider to use and creates the bucket and keys there; nothing is
set up yet.

## Run by hand

```bash
cd deploy/staging
docker compose run --rm backup pg-backup.sh          # a backup now
docker compose run --rm backup pg-restore-check.sh   # restore test now
docker compose exec backup ls -lh /backups
```

## Restore after a disaster

1. Stop writers: `docker compose stop api worker web`.
2. Pick a dump (local `/backups` volume or the bucket); check it: `sha256sum -c <file>.sha256`.
3. If it ends in `.enc`: `openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -in <file>.enc -out javob.dump` (asks for the passphrase).
4. Restore as the owner into the existing database (replaces its contents):
   `docker compose exec -T postgres pg_restore -U javob -d javob --clean --if-exists --exit-on-error < javob.dump`
5. Start again: `docker compose up -d`. Messages that arrived after the dump are lost unless
   Telegram/Meta re-deliver them; webhooks retried by the channels are stored again.

## Next step: point-in-time recovery

A daily dump can lose up to a day of data. Before many paying clients, add continuous WAL
archiving (e.g. WAL-G or pgBackRest to the same off-site bucket) so the database can be restored
to any minute. The stages doc lists it; it needs the storage above first.
