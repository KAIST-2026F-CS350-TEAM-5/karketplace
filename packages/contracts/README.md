# Shared HTTP contracts

This package starts the frontend/backend handoff with the draft's response view models, error
codes and HTTP envelopes. It has no database or server-framework dependencies. Concrete route
tables, input schemas and socket events will arrive with their feature work.

The initial models come from `karketplace_draft`, `impl/backend` at `7a0f24a`. They describe the
existing draft wire format; their presence does not resolve open requirements or authorize any
action. The server remains responsible for ownership, roles and every business rule.

Consumers import from `@karketplace/contracts`. TypeScript reads the source types; runtime
imports use `dist`, built before the web app by the workspace's dependency order. `pnpm dev`
first builds this package, then watches it alongside the web client.
