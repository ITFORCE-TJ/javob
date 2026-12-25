# Staging

Configuration for a single staging server: Postgres (pgvector), Redis, MinIO, the API, the
worker, the web app and Caddy (automatic HTTPS). **Nothing is deployed yet**: this folder is
ready for when a server and domains exist.

Launching the pilot on this server, step by step (server hardening, keys, checks, onboarding
companies, daily review): `docs/pilot.md`.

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

## Behind an existing Caddy

When the server already runs Caddy (or nginx) on ports 80 and 443 for other sites, Javob runs
without its own `caddy` service and the host proxy forwards the two domains to it.

1. In `.env` uncomment `COMPOSE_FILE`, `WEB_HOST_PORT` and `API_HOST_PORT` (the defaults 3200 and
   4200 must be free: `sudo ss -tlnp | grep -E ':(3200|4200) '` prints nothing). Every
   `docker compose` command in this folder then uses `docker-compose.host-caddy.yml`: web on
   `127.0.0.1:3200`, API on `127.0.0.1:4200`, no `caddy` container. `ACME_EMAIL` still has to be set.
2. `docker compose up -d --build`, then `curl -s http://127.0.0.1:4200/health/ready`.
3. Append the blocks from `Caddyfile.host` to the host's Caddyfile with your two domains, then
   check and reload without dropping the other sites:

   ```bash
   sudo cp /etc/caddy/Caddyfile /etc/caddy/Caddyfile.bak-$(date +%F)
   sudo caddy validate --config /etc/caddy/Caddyfile
   sudo systemctl reload caddy      # graceful: running sites keep serving
   ```

4. `https://API_DOMAIN/health/ready` and `https://APP_DOMAIN/register` open with valid certificates.

If `caddy validate` fails, nothing has changed yet: fix the file or restore the `.bak` copy.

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
- Public pages for the Meta app: `https://APP_DOMAIN/privacy` and `/data-deletion` show
  `LEGAL_ENTITY_NAME` and `LEGAL_CONTACT_EMAIL`.
- One-off scripts run in the API image, e.g.
  `docker compose run --rm api node dist/scripts/pilot-report.js --tenant <id>`.
