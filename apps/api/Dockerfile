# syntax=docker/dockerfile:1.7
#
# GRS API (NestJS) — multi-stage image. Build context MUST be the repository root:
#
#   docker build -f apps/api/Dockerfile -t grs-api .
#
# The same image runs the API and the export worker:
#   API:     node dist/src/main
#   Worker:  node dist/src/jobs/export-worker.js
#
# NOTE: production today runs on Vercel serverless (apps/api/vercel.json). This image exists so the API can be run
# reproducibly anywhere else (local, CI, a VM, a container platform) without hand-built environments.

ARG NODE_VERSION=22

# ---- deps + build ----------------------------------------------------------
FROM node:${NODE_VERSION}-bookworm-slim AS build
ENV PNPM_HOME=/pnpm CI=true
ENV PATH=$PNPM_HOME:$PATH
RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/* \
  && corepack enable \
  && corepack prepare pnpm@9.15.9 --activate
WORKDIR /repo

# Copy only manifests + the Prisma schema first so the dependency layer is cached.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
COPY apps/api/package.json apps/api/package.json
COPY apps/dashboard/package.json apps/dashboard/package.json
COPY apps/api/prisma apps/api/prisma
# postinstall runs `prisma generate`
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
  pnpm install --frozen-lockfile --filter api...

COPY apps/api apps/api
RUN pnpm --filter api run build

# ---- runtime ---------------------------------------------------------------
FROM node:${NODE_VERSION}-bookworm-slim AS runtime
RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl ca-certificates tini \
  && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production PORT=3000
WORKDIR /repo
# Keep the pnpm layout (symlinks) intact so the generated Prisma client resolves.
COPY --from=build --chown=node:node /repo/node_modules ./node_modules
COPY --from=build --chown=node:node /repo/apps/api ./apps/api
COPY --from=build --chown=node:node /repo/package.json ./package.json
USER node
WORKDIR /repo/apps/api
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/health/live').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["node", "dist/src/main"]
