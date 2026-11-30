# Karketplace

KAIST CS350 Introduction to Software Engineering, Fall 2026, Team 5.

Karketplace is a web platform where verified KAIST students sell, give away, request and exchange
used items. Team 14 is the client and wrote the requirements; Team 5 designs and builds the system.

## Development

Use Node.js 26.13.1 (recorded in `.node-version`) and pnpm 12.5.1 (pinned in `package.json`).
The workspace accepts Node.js 26.13.0 or later, and `pnpm install` refuses anything older; local
validation and CI use the recorded version.

```sh
pnpm install --frozen-lockfile
pnpm dev
```

`pnpm dev` starts the SvelteKit app in [`apps/web`](apps/web), normally at
<http://localhost:5173>. Shared styles, controls and the responsive shell can be reviewed at
`/dev/ui` in development mode. The public home and development preview run without a backend.

Run the same checks as CI from the repository root:

```sh
pnpm lint
pnpm check
pnpm test:unit
pnpm build
```

`pnpm fmt` formats the frontend and toolchain files. Existing specification documents and
collaboration templates are excluded. `pnpm start` serves the production build on port 3000;
`pnpm preview` starts a local Vite preview. See the [web README](apps/web/README.md) for details.

After building, run `pnpm --filter @karketplace/web test:e2e` for the shared UI browser checks.
Install Chromium once with `pnpm --filter @karketplace/web exec playwright install chromium`.
The suite starts development and production servers and checks that `/dev/ui` returns 404 in
production. CI stores its browser report and screenshots as an artifact.

Shared response types live in `packages/contracts`. The root `pnpm dev` builds them once, then
watches the contracts and web client together. The [data boundary guide](apps/web/docs/data-boundary.md)
describes the gateway, private query cache and action helpers. The public home works by itself.
For local sign-up, sign-in and listing discovery, see the
[local API setup](apps/web/README.md#local-authentication).

## Run the stack

[`compose.yaml`](compose.yaml) runs the whole system as it is deployed: PostgreSQL, Valkey,
S3-compatible storage (RustFS), the API ([`apps/api/Dockerfile`](apps/api/Dockerfile)) and the
web app ([`apps/web/Dockerfile`](apps/web/Dockerfile)) behind one reverse proxy (Caddy,
[`deploy/proxy/Caddyfile`](deploy/proxy/Caddyfile)). It works with Docker Compose v2 and
podman-compose:

```sh
cp .env.example .env
docker compose up -d --build       # or: podman-compose up -d --build
```

Then open <http://localhost:8080>. The proxy is the only published port, on `127.0.0.1`
(`KARKETPLACE_HTTP_PORT` in `.env`; change `APP_ORIGIN` with it); the other services are reachable
only inside the compose network and keep their data in named volumes. The proxy sends `/api/*` and
`/ws` to the API and everything else to the web app, so the browser sees one origin and the
session cookie and the origin check work as in production. Once PostgreSQL is healthy, the one-shot
`migrate` service applies the pending database migrations and exits; the API starts after it, when
Valkey and RustFS are healthy too, and the proxy opens once the API and the web app are healthy.
`curl -i http://localhost:8080/api/v1/health` reports the API and its services.

To work on the web app against the stack, set `KARKETPLACE_API_PROXY_TARGET=http://localhost:8080`
in `apps/web/.env` and run `pnpm dev`: Vite forwards `/api/v1` and `/ws` through the proxy, and the
API also accepts the dev server's origin, `http://localhost:5173` (`KARKETPLACE_DEV_ORIGIN`).

With `EMAIL_SENDER=log`, as in `.env.example`, the API prints every email to its log, including
verification and password reset codes: `docker compose logs api` (or `podman-compose logs api`).
The [API README](apps/api/README.md#accounts) walks through sign-up with curl. To make a verified
account an administrator, run `docker compose exec api npm run admin:grant -- <email>` (or
`podman-compose exec api npm run admin:grant -- <email>`).
`docker compose down` stops the stack and keeps the data; `docker compose down -v` also deletes
the volumes. To run the API on the host against the stack's services instead, see the
[API README](apps/api/README.md#run).

To put the same stack on a single-node k3s server, follow [`deploy/k3s`](deploy/k3s/README.md).

## Documents

| Document                                      | Location                          |
| --------------------------------------------- | --------------------------------- |
| Software Requirements Specification (Team 14) | [`docs/srs/`](docs/srs)           |
| Software Design Description (Team 5)          | [`docs/sdd/`](docs/sdd)           |
| UML sources (Mermaid `.mmd`)                  | [`docs/uml/`](docs/uml)           |
| Client and team meeting records               | [`docs/meetings/`](docs/meetings) |
| Architecture decision records                 | [`docs/adr/`](docs/adr)           |

## How we work

See [CONTRIBUTING.md](CONTRIBUTING.md): issues on the Kanban board, one branch and one pull request
per issue, a review by another team member before every merge, and traceability from SRS
requirement ids to issues, pull requests and tests.

## Team

| Member        | Role                                                        |
| ------------- | ----------------------------------------------------------- |
| Chanhyok Park | Infrastructure and backend                                  |
| Dohyun Lim    | Frontend                                                    |
| Wonyeong Yu   | UI/UX design                                                |
| Sanggeun Oh   | Realtime and storage; schedule and requirement traceability |
