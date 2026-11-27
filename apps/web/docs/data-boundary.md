# Frontend data boundary

Each application root owns one `HttpGateway` and one TanStack Query client, installed by
`DataProvider`. On the first application route, the browser checks the API cookie with
`GET /api/v1/me`. Protected content stays hidden until the API confirms the current account.

## Ownership and responsibilities

| Location                              | Responsibility                                                               |
| ------------------------------------- | ---------------------------------------------------------------------------- |
| `packages/contracts`                  | API response models, result/error types and HTTP envelopes                   |
| `lib/gateway/transport.ts`            | Same-origin JSON and multipart requests, envelopes and safe transport errors |
| `lib/gateway/http-gateway.svelte.ts`  | Session generation, stale-result rejection and mutation revision             |
| `lib/gateway/context.ts`              | Per-component-tree gateway access; no global instance                        |
| `lib/client/query.svelte.ts`          | Private query keys, owner-tagged results and loading/error presentation      |
| `lib/client/action.svelte.ts`         | Duplicate submission guard, no write replay and confirmed-write invalidation |
| `components/app/data-provider.svelte` | Query client lifetime, account-change cleanup and revision invalidation      |

Feature methods wrap typed requests with their own input and result types. A request uses a
path relative to `/api/v1`. Generic gateway requests require an authenticated view by default.
The gateway exposes separate methods for the public authentication endpoints.
Request-body and response-item validation belong to the concrete feature contract; the transport
validates the envelope, not the shape of an arbitrary generic item.

The transport sends same-origin cookies, uses no browser cache, preserves field errors and retry
delays, and maps unreadable proxy responses to safe messages. GET requests have a 15-second
timeout and accept cancellation. Writes have no automatic timeout, retry or reconnect replay.
Page reads return one page and its cursor; they never silently truncate or aggregate a list.

## Account session

The API owns the HttpOnly session cookie. Login and logout update the current session on a
confirmed response. Password reset and notifications from another tab trigger a fresh session
check. Those tab notifications carry only a change signal. A failed check shows a retry state
and keeps private content hidden. The auth forms send credentials directly to the gateway, so
passwords and temporary codes never enter TanStack's mutation cache.

A visibility or reconnect check keeps an open editor in place when the API confirms the same
account and role. Account changes retire previous data and failed checks still require a retry.

The server redirects a protected page request without a session cookie to sign in. The browser
gate then waits for the API to validate the cookie before it renders protected content. Future
server-side loads of private data must validate their session with the API before returning it.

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
