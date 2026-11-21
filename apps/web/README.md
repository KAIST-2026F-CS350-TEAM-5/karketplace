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

## Item requests

Open **Requests** after signing in. Search the active board by keyword, category or desired
condition. Sort by newest, nearest deadline or highest budget. The board keeps the applied filters
and API cursor in the URL when you open a request.

Posting a request requires a description. Title, category, maximum budget, desired condition and
deadline are optional. The API uses Korea time to expire requests. Requesters can edit active
requests and confirm fulfillment, cancellation or removal. Other students can respond to an
active request with a message. The API creates or reuses a private conversation and the detail
page confirms the response.

## Listing discovery

After signing in, open **Listings** from the shared navigation. The browse and detail pages use
`GET /api/v1/listings`, `GET /api/v1/listings/{id}` and the protected photo route
`GET /api/v1/images/{id}`. Search, filters, sorting and the current cursor stay
in the URL. The detail page's back link restores that URL. Search submits the chosen filters
together and starts at the first page. Use **Next page** when the API returns another cursor.

The draft API's demo seed can provide items and photos for a local review. See its README for
the seed command and demo accounts. `tests/listings.spec.ts` exercises discovery with a browser
API fixture and can be run without a seeded database.

## Publishing and managing listings

Choose **New listing** in Listings. Sales require a positive whole-won price and giveaways
send a null price. Select one to seven JPEG, PNG or WebP photos up to 10 MB each, order them
and optionally describe them. Saving uploads selected files to `POST /api/v1/uploads/images`
before sending the listing with its photo IDs. A retry uses any photos that already uploaded
successfully in that editor.

An owner can edit available or reserved listings, remove their listing, and mark an available
item as exchanged outside Karketplace. Editing uses `If-Match` with the version the form
loaded. A conflict keeps the local form and offers to load the latest version. The API confirms
listing state and enforces ownership, restrictions and photo attachment rules.
