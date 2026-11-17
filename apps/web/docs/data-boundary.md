# Frontend data boundary

Each application root owns one `HttpGateway` and one TanStack Query client, installed by
`DataProvider`. The root does not discover a session or request private data yet. It stays
anonymous until the authentication feature supplies a server-confirmed session view.

## Ownership and responsibilities

| Location                              | Responsibility                                                               |
| ------------------------------------- | ---------------------------------------------------------------------------- |
| `packages/contracts`                  | Draft response models, result/error types and HTTP envelopes                 |
| `lib/gateway/transport.ts`            | Same-origin JSON requests, response envelopes and safe transport failures    |
| `lib/gateway/http-gateway.svelte.ts`  | Session generation, stale-result rejection and mutation revision             |
| `lib/gateway/context.ts`              | Per-component-tree gateway access; no global instance                        |
| `lib/client/query.svelte.ts`          | Private query keys, owner-tagged results and loading/error presentation      |
| `lib/client/action.svelte.ts`         | Duplicate submission guard, no write replay and confirmed-write invalidation |
| `components/app/data-provider.svelte` | Query client lifetime, account-change cleanup and revision invalidation      |

Feature methods will wrap typed requests with their own input and result types. A request uses a
path relative to `/api/v1`. Public auth endpoints must opt into `auth: 'public'`; the default
requires an authenticated client view. These client checks do not replace server authorization.
Request-body and response-item validation belong to the concrete feature contract; the transport
validates the envelope, not the shape of an arbitrary generic item.

The transport sends same-origin cookies, uses no browser cache, preserves field errors and retry
delays, and maps unreadable proxy responses to safe messages. GET requests have a 15-second
timeout and accept cancellation. Writes have no automatic timeout, retry or reconnect replay.
Page reads return one page and its cursor; they never silently truncate or aggregate a list.

## Queries and actions

`createQuery(gateway, key, load, options)` takes reactive key and loader functions. Include every
route parameter and URL filter in the key; pass the loader's abort signal to the request.
Private reads run only in the browser for an authenticated view. The presentation union is
`idle`, `loading`, `ready` or `error`.

Keys include the principal generation and user id. Results also carry their owner and resource
key internally, so a render cannot expose earlier data while cache cleanup is still pending.
`keepPrevious` retains earlier results only within the same principal. Background errors replace
stale data. Signing out or changing accounts cancels and removes old private queries.

`createAction(gateway, run, options)` owns a TanStack mutation. `submit` returns a typed result,
or `null` for an overlapping submission by the same principal. The duplicate guard is synchronous.
After a confirmed write, it joins invalidation of that principal's queries; the screen handles
navigation or feedback after an `ok` result. A late result from a former principal cannot confirm,
clear pending state or show errors on the new account's screen.

## Validation and development fixture

`/dev/data` is a browser-test fixture with synthetic session views and intercepted `/_preview/`
requests. It is not an authentication implementation and returns 404 in production.

From the repository root:

```sh
pnpm install --frozen-lockfile
pnpm lint
pnpm check
pnpm test:unit
pnpm build
pnpm --filter @karketplace/web test:e2e
```

The unit checks use Node's built-in test runner. Browser checks exercise account transitions,
pending requests, parameter changes, duplicate writes, errors, provider isolation and production
fixture exclusion in addition to the shared-UI suite.
