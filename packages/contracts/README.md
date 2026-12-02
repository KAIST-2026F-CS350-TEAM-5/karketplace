# Shared wire contract

`@karketplace/contracts` holds everything that crosses the wire between the web client and the
API: response view models, input types, product limits, error codes, HTTP envelopes, the route
model with its request schemas, and the server-to-client socket events. The package has no
database or server-framework dependency; its only runtime dependency is Valibot.

Describing an operation here does not authorize it. The server remains responsible for ownership,
roles and every business rule.

| Module                                | Contents                                                               |
| ------------------------------------- | ---------------------------------------------------------------------- |
| `domain.ts`                           | Response view models and enum value lists                              |
| `auth.ts`, `listing.ts`, `request.ts` | Paths and input types the web client sends                             |
| `limits.ts`                           | Product limits both sides enforce (lengths, counts, durations, paging) |
| `errors.ts`, `http.ts`                | Error codes with their HTTP status, envelopes, headers, ETag helpers   |
| `routes.ts`                           | Route model, the route table, URL builders, the validation error body  |
| `schemas.ts`                          | Valibot request schemas and `toFieldErrors`                            |
| `events.ts`                           | Socket events: ids only, parsed with `parseServerEvent`                |
| `time.ts`                             | Calendar dates in Korea time; a `yyyy-mm-dd` day as a `Date` and back  |
| `checks.ts`                           | Compile-time checks that the modules agree                             |

A route entry names its method, path template, session requirement, success status, response
kind, request schemas and the error codes it may raise. Path parameters, the request body, the
query and the response data are typed from that entry. See `routes.ts` for the registration,
sign-in and session endpoints (their paths are the `AUTH_PATHS` the web client uses, checked in
`checks.ts`), the listing and photo endpoints (their paths, methods, upload field, inputs and
responses are those of `listing.ts` and `domain.ts`, checked the same way), the item request
endpoints (their paths, inputs and responses are those of `request.ts` and `domain.ts`, checked the
same way, as is the convention the web client's `changeRequest` relies on: each `RequestCommand`
but `remove` is the POST route `<command>Request` at `<requestPath>/<command>`, and `remove` is
the DELETE `removeRequest`), the conversation and request response endpoints, and the meeting
proposal, arrangement response and transaction detail endpoints.

Consumers import from `@karketplace/contracts`. TypeScript reads the source types; runtime
imports use `dist`, built before the web app by the workspace's dependency order. `pnpm dev`
first builds this package, then watches it alongside the web client.

Run `pnpm --filter @karketplace/contracts test:unit` for the URL builder, validation answer,
request schema, paging and socket event tests. The root `pnpm test:unit` runs them before the web unit tests.

System messages retain a null `senderId`. Optional `Message.actorId` identifies the participant who initiated a meeting proposal or withdrawal, so clients can align the notice with that participant without treating it as an ordinary chat message.
