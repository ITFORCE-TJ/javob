# syntax=docker/dockerfile:1.7
# Javob API and worker image. Build from the repo root:
#   docker build -f apps/api/Dockerfile -t javob-api .
# Targets: runtime (default: API; worker = same image with `node dist/worker.js`),
#          migrate (runs `prisma migrate deploy` as the table owner, then exits).
ARG NODE_VERSION=22

FROM node:${NODE_VERSION}-bookworm-slim AS base
ENV CI=true
RUN corepack enable
WORKDIR /repo

FROM base AS deps
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/
RUN --mount=type=cache,id=pnpm-store,target=/root/.local/share/pnpm/store \
    pnpm install --frozen-lockfile --filter @javob/api...

FROM deps AS build
COPY tsconfig.base.json ./
COPY packages/shared packages/shared
COPY apps/api apps/api
# prisma.config.ts reads DATABASE_URL even for `prisma generate`; nothing connects during the build.
ENV DATABASE_URL=postgresql://build:build@localhost:5432/build
RUN pnpm --filter @javob/shared build && pnpm --filter @javob/api build
# Production node_modules + dist only, with @javob/shared copied in.
RUN --mount=type=cache,id=pnpm-store,target=/root/.local/share/pnpm/store \
    pnpm --filter @javob/api deploy --prod --legacy /out

# One-off migration job (has the Prisma CLI and the migrations folder).
FROM build AS migrate
WORKDIR /repo/apps/api
ENV DATABASE_URL=
USER node
CMD ["node_modules/.bin/prisma", "migrate", "deploy"]

FROM node:${NODE_VERSION}-bookworm-slim AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build --chown=node:node /out ./
USER node
EXPOSE 4000
HEALTHCHECK --interval=15s --timeout=3s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||4000)+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/main.js"]
