# API NestJS de ev-brain. Contexto de build = raíz del repo:
#   docker build -f apps/api/Dockerfile .
# Se conserva node_modules completo (incluye prisma CLI y tsx) para poder
# correr `prisma migrate deploy` y los scripts de aprovisionamiento dentro
# del mismo contenedor (pnpm --filter api provision ...).
FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/* \
  && corepack enable && corepack prepare pnpm@9.0.6 --activate
WORKDIR /repo
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/
RUN pnpm install --frozen-lockfile --filter api...
COPY apps/api apps/api
WORKDIR /repo/apps/api
RUN pnpm exec prisma generate && pnpm build
ENV NODE_ENV=production
EXPOSE 3000
# Migraciones pendientes primero; si fallan, el contenedor no arranca.
CMD ["sh", "-c", "pnpm exec prisma migrate deploy && node dist/src/main.js"]
