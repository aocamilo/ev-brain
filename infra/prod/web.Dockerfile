# PWA (apps/web) compilada y servida por Caddy, que además hace de proxy
# HTTPS hacia la API. Contexto de build = raíz del repo.
FROM node:22-bookworm-slim AS build
RUN corepack enable && corepack prepare pnpm@9.0.6 --activate
WORKDIR /repo
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/web/package.json apps/web/
RUN pnpm install --frozen-lockfile --filter web...
COPY apps/web apps/web
RUN pnpm --filter web build

FROM caddy:2.10-alpine
COPY --from=build /repo/apps/web/dist /srv
COPY infra/prod/Caddyfile /etc/caddy/Caddyfile
