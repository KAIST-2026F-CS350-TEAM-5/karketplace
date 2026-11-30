# Karketplace API image. Build context: the repository root.
#   podman build -f apps/api/Dockerfile -t localhost/karketplace-api:local .
#   (or: docker build -f apps/api/Dockerfile -t localhost/karketplace-api:local .)
#
# One image, two commands:
#   server     (default)  node dist/main.js
#   migrations            node node_modules/prisma/build/index.js migrate deploy
# and one maintenance script, run inside a running API container with `npm run`:
#   admin:grant -- EMAIL  make a verified account an administrator
# The migration command reads prisma.config.ts and prisma/migrations from /app and DATABASE_URL
# from the environment; compose runs it as the one-shot `migrate` service before `api` starts.
#
# NODE_IMAGE follows .node-version and PNPM_IMAGE the `packageManager` pin in package.json; change
# them together with those files.

ARG NODE_IMAGE=docker.io/library/node:26.13.1-slim
ARG PNPM_IMAGE=ghcr.io/pnpm/pnpm:12.5.1

FROM ${PNPM_IMAGE} AS pnpm

# ---- base: Node plus what Prisma needs, shared by the build and the runtime stage ----
FROM ${NODE_IMAGE} AS base
# openssl lets Prisma pick its schema-engine build at install time and run it later, so both
# stages need the same one.
RUN export DEBIAN_FRONTEND=noninteractive \
	&& apt-get update \
	&& apt-get install -y --no-install-recommends openssl ca-certificates \
	&& rm -rf /var/lib/apt/lists/*
ENV CHECKPOINT_DISABLE=1 \
	PRISMA_HIDE_UPDATE_MESSAGE=1

# ---- build: install, compile contracts + API, then a pruned production deploy into /out ----
FROM base AS build
# sharp, the API's native addon, installs a prebuilt binary (libvips included) for this base, so
# nothing is compiled here; an addon without one would need python3, make and g++. The pnpm image
# ships a standalone pnpm executable; it runs on this base (same Debian release).
COPY --from=pnpm /opt/pnpm /opt/pnpm
RUN ln -s /opt/pnpm/pnpm /usr/local/bin/pnpm
ENV CI=true
WORKDIR /repo

COPY . .
# Only the API and what it depends on (contracts). Install scripts (Prisma's engine download) run
# here, on the same OS and libc as the runtime stage, so the binaries they fetch match the runtime.
RUN --mount=type=cache,id=karketplace-pnpm-store,target=/var/cache/pnpm \
	pnpm install --frozen-lockfile --store-dir /var/cache/pnpm --filter @karketplace/api...
# Topological: contracts (tsc) first, then the API's `prisma generate && nest build`.
RUN pnpm --filter @karketplace/api... build
# Production node_modules plus each package's `files`: the API's dist, prisma and
# prisma.config.ts, and a copy of the contracts with their dist.
RUN --mount=type=cache,id=karketplace-pnpm-store,target=/var/cache/pnpm \
	pnpm --filter @karketplace/api --prod deploy --store-dir /var/cache/pnpm /out

# ---- runtime: base plus the deploy, nothing from the build stage's tools ----
FROM base AS runtime
# The update notifier would print an "npm notice" block after every `npm run admin:grant` (and
# try to reach the registry).
ENV NODE_ENV=production \
	PORT=3001 \
	NPM_CONFIG_UPDATE_NOTIFIER=false
WORKDIR /app
# Owned by root, read-only to the process user.
COPY --from=build /out ./
USER node
EXPOSE 3001
CMD ["node", "dist/main.js"]
