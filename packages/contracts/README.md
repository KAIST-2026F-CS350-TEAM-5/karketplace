# Shared HTTP contracts

This package starts the frontend/backend handoff with the draft's response view models, error
codes and HTTP envelopes. `auth.ts` adds the draft's auth paths, input types and field limits.
`listing.ts` defines listing and photo paths, search and upload limits, and the inputs for browse
and listing writes.
The package has no database or server-framework dependencies.

The initial models come from `karketplace_draft`, `impl/backend` at `7a0f24a`. They describe the
existing draft wire format; their presence does not resolve open requirements or authorize any
action. The server remains responsible for ownership, roles and every business rule.

Consumers import from `@karketplace/contracts`. TypeScript reads the source types; runtime
imports use `dist`, built before the web app by the workspace's dependency order. `pnpm dev`
first builds this package, then watches it alongside the web client.

`request.ts` contains item-request paths, inputs and search parameters, the response receipt
and the Korea-time calendar date helper.
