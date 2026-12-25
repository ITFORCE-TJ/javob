# Staging

Configuration for a single staging server: Postgres (pgvector), Redis, MinIO, the API, the
worker, the web app and Caddy (automatic HTTPS). **Nothing is deployed yet**: this folder is
ready for when a server and domains exist.

## What you need

- A Linux server with Docker Engine 25+ and the compose plugin, ports 80 and 443 open.
- Two DNS A records pointing at it, e.g. `app.staging.example.tj` (web) and
  `api.staging.example.tj` (API and webhooks).

## First start

```bash
git clone git@github.com:ITFORCE-TJ/javob.git && cd javob/deploy/staging
cp .env.example .env        # fill in every empty value (commands are in the file)
docker compose up -d --build
docker compose ps           # migrate: exited (0); api, web: healthy
```

Order on start: `postgres` creates the `javob_app` role (first start only) → `migrate` applies
Prisma migrations as the owner and exits → `api` and `worker` start as `javob_app` (Row Level
Security applies) → `web` → `caddy` gets certificates.

Check: `https://API_DOMAIN/health/ready` shows database and redis `up`, and
`https://APP_DOMAIN/register` opens the registration form.

## Update

```bash
git pull && docker compose up -d --build   # migrate runs again before the new api starts
```

## Notes

- `SECRETS_ENCRYPTION_KEY` encrypts channel tokens in the database. Losing it means reconnecting
  every channel; keep a copy in a password manager. Rotation: see `apps/api/src/crypto`.
- Postgres and MinIO data live in Docker volumes. The `backup` service dumps Postgres daily and
  tests a restore monthly; turn on encryption and the off-site copy before real clients
  (`deploy/backup/README.md`).
- Monitoring: set `METRICS_TOKEN` for `/metrics`, `SENTRY_DSN` for errors and the two
  `ALERT_TELEGRAM_*` values for alerts (`docs/operations.md`).
- MinIO is only reachable inside the compose network.
