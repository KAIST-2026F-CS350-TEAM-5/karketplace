# Karketplace web

The SvelteKit client lives in `apps/web`. This first frontend step contains a minimal home page
and the development toolchain. Feature screens and the shared UI will follow in separate issues.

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

This baseline needs no backend services or application secrets. Backend integration and deployment
configuration will be added with their own issues.
