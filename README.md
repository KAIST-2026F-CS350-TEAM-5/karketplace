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
