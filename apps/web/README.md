# Karketplace web

The SvelteKit client lives in `apps/web`. It provides common styles, reusable controls and the
responsive shell for feature screens. See [shared frontend presentation](docs/shared-ui.md) for
component boundaries, visual rules and browser checks.

## Development

From the repository root, install with `pnpm install --frozen-lockfile` and run `pnpm dev`.
The development server prints its URL, normally <http://localhost:5173>.

To run a web command directly:

```sh
pnpm --filter @karketplace/web check
pnpm --filter @karketplace/web lint
```

SvelteKit 3 configuration lives in `vite.config.ts`. TypeScript extends the framework's
`$app/tsconfig` and enables strict checking. ESLint checks TypeScript and Svelte; Oxfmt runs from
the workspace root. The Node adapter produces a standalone server in `apps/web/build`.

## Production build

Run these commands from the repository root:

```sh
pnpm build
pnpm start
```

The Node server defaults to port 3000. `HOST`, `PORT` and `ORIGIN` can be set in the environment
when a deployment needs them. For a local Vite preview instead, run `pnpm preview` after building.

## Local authentication

Run the NestJS API from `karketplace_draft` (`impl/backend`) with its local database and services.
Set the backend's `APP_ORIGIN` to the origin you open in your browser, for example
`http://localhost:5173`. Then set `KARKETPLACE_API_PROXY_TARGET=http://localhost:3001` in
`apps/web/.env` (use your API's local port) and run `pnpm dev` from the workspace root. Vite forwards
`/api/v1` to the API and preserves the browser origin. The draft's local email adapter prints
the test verification and reset codes to the API log.

The public home links to `/signup` and `/login`. Successful sign-in opens `/account`, where the
student can confirm their session and sign out. Production serves `/api/v1` through its same-origin
reverse proxy. Browser tests provide their own API fixture and run without backend services.
