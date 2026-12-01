/**
 * `@karketplace/contracts`: everything that crosses the wire between `apps/web` and `apps/api`.
 *
 * - `domain.ts`: response view models and enum value lists.
 * - `auth.ts`, `listing.ts`, `request.ts`: paths and input types the web client sends.
 * - `limits.ts`: product limits both sides enforce.
 * - `errors.ts`: `GatewayErrorCode`, `GatewayError`, `Result`, code ↔ HTTP status.
 * - `http.ts`: prefix, headers, envelopes, ETag helpers.
 * - `schemas.ts`: Valibot request schemas and `toFieldErrors`.
 * - `routes.ts`: the route model and the route table.
 * - `events.ts`: server-to-client WebSocket events.
 * - `time.ts`: calendar dates in the service time zone, and a `yyyy-mm-dd` day as a `Date`.
 */
export * from './auth.ts';
export * from './domain.ts';
export * from './errors.ts';
export * from './events.ts';
export * from './http.ts';
export * from './limits.ts';
export * from './listing.ts';
export * from './request.ts';
export * from './routes.ts';
export * from './schemas.ts';
export * from './time.ts';
