# Karketplace web image (SvelteKit, adapter-node). Build context: the repository root.
#   podman build -f apps/web/Dockerfile -t localhost/karketplace-web:local .
#   (or: docker build -f apps/web/Dockerfile -t localhost/karketplace-web:local .)
#
# Runtime environment: ORIGIN, the one URL the browser opens (for example http://localhost:8080,
# the compose proxy), and PORT (3000). The server renders pages only; the browser calls /api/v1
# and /ws on the same origin, so the web container never talks to the API itself.
#
# NODE_IMAGE follows .node-version and PNPM_IMAGE the `packageManager` pin in package.json; change
# them together with those files (and with apps/api/Dockerfile).

ARG NODE_IMAGE=docker.io/library/node:26.13.1-slim
ARG PNPM_IMAGE=ghcr.io/pnpm/pnpm:12.5.1

FROM ${PNPM_IMAGE} AS pnpm

# ---- build: install, compile the contracts, then `vite build` into apps/web/build ----
FROM ${NODE_IMAGE} AS build
COPY --from=pnpm /opt/pnpm /opt/pnpm
RUN ln -s /opt/pnpm/pnpm /usr/local/bin/pnpm
ENV CI=true
WORKDIR /repo

COPY . .
RUN --mount=type=cache,id=karketplace-pnpm-store,target=/var/cache/pnpm \
	pnpm install --frozen-lockfile --store-dir /var/cache/pnpm --filter @karketplace/web...
# Topological: contracts (tsc) first, then the web app.
ARG PUBLIC_BASE_PATH=""
RUN pnpm --filter @karketplace/web... build

# ---- runtime ----
# adapter-node bundles every package that is not a runtime `dependency` into build/, and the web
# app has none, so the server needs only build/ and package.json (for "type": "module").
FROM ${NODE_IMAGE} AS runtime
ENV NODE_ENV=production \
	PORT=3000
WORKDIR /app
# Owned by root, read-only to the process user.
COPY --from=build /repo/apps/web/package.json ./package.json
COPY --from=build /repo/apps/web/build ./build
USER node
EXPOSE 3000
CMD ["node", "build"]
