# @karketplace/api

The Karketplace server: NestJS 12 (ESM) with Prisma 7 on PostgreSQL, Valkey and S3-compatible
object storage (RustFS). REST lives under `/api/v1` and the WebSocket endpoint is `/ws`; the wire
contract is `@karketplace/contracts` (`packages/contracts`): routes, schemas, envelopes, error codes
and socket events. The API currently has its request pipeline, the domain event bus, the ports to
the external services and `GET /api/v1/health`; the feature modules are added one at a time.

## Run

The API needs PostgreSQL, Valkey and an S3-compatible store reachable at the addresses in `.env`.
This repository has no compose stack for them yet (a later issue adds one), so start them yourself,
for example as containers on their default ports.

1. `cp .env.example .env` and change the addresses if your services differ.
2. `pnpm --filter @karketplace/api db:deploy` creates the tables.
3. `pnpm api:dev` (from the repository root) builds the contracts, then watches them and runs the
   API with reload on `http://localhost:3001/api/v1`. Without watching:
   `pnpm --filter @karketplace/contracts build`, `pnpm --filter @karketplace/api build`, then
   `pnpm --filter @karketplace/api start`.
4. `curl -i http://localhost:3001/api/v1/health` answers 200 with
   `{"data":{"status":"ok","database":"up","valkey":"up","storage":"up"}}` when all three answer,
   and 503 with `"status":"degraded"` and the one that is `down` otherwise. The health probe is an
   operational endpoint for container health checks and people, outside the contract's route
   table, so its 503 carries the same `{ data }` report instead of the error envelope.

The bucket (`S3_BUCKET`) is created at start-up when it is missing. Emails are printed to the log
while `EMAIL_SENDER=log`. The root `pnpm dev` builds the contracts, then runs their watcher and the
web app; it does not start the API.

## Scripts

Run them with `pnpm --filter @karketplace/api <script>`, or `pnpm test:api` from the root.

| Script        | What it does                                                                    |
| ------------- | ------------------------------------------------------------------------------- |
| `start:dev`   | Generate the Prisma client, then run the API from `src` with reload (`.env`).   |
| `build`       | Generate the Prisma client, then compile `src` to `dist` with the Nest CLI.     |
| `start`       | Run the compiled API from `dist` (needs `build` and the contracts build).       |
| `check`       | Generate the Prisma client, then type-check `src`, `test` and the config files. |
| `test`        | Unit tests (`test/unit/**/*.spec.ts`, Vitest); no database or other services.   |
| `test:watch`  | The same in watch mode.                                                         |
| `db:generate` | Generate the Prisma client into `src/generated/prisma` (not committed).         |
| `db:deploy`   | Apply the pending migrations to `DATABASE_URL`.                                 |
| `db:migrate`  | Create a migration from changes to `prisma/schema.prisma` and apply it.         |

## Configuration

`cp .env.example .env`. The values match PostgreSQL, Valkey and an S3-compatible store on
localhost; every variable is explained in the file. `src/config/config.schema.ts` validates the
whole environment at start-up and refuses to start with a list of every invalid variable. Secret
values (`DATABASE_URL` and `VALKEY_URL`, which may carry passwords, `S3_ACCESS_KEY`,
`S3_SECRET_KEY`, `JWE_SECRET`, `RESEND_API_KEY`) are never printed, and an `APP_ORIGIN` entry
that is not an origin is named by its position only, since a pasted URL may carry a password. The
rejected value of another setting, such as `LOG_FORMAT=xml`, may be printed. It is the only code
that reads `process.env`: everything else injects `AppConfig` with `@Inject(APP_CONFIG)`.

Prisma 7 does not read `.env` itself; the `db:*` scripts pass it with
`node --env-file-if-exists=.env`, and a `DATABASE_URL` in the environment works as well.

## Layout

- `src/main.ts`: start-up. Loads the configuration, creates the app, applies `configureApp`
  (`src/app.setup.ts`: request id and access log, the `/api/v1` prefix, the `/ws` adapter) and
  listens on `PORT`.
- `src/app.module.ts`: `ConfigModule`, `CommonModule`, `InfrastructureModule`, then one module per
  feature.
- `src/config`: `AppConfig` from the environment (Valibot).
- `src/common`: `errors/app-error.ts`, `http/` (`@Endpoint`, parameter decorators, interceptor,
  exception filter, origin guard, request id), `persistence/` (`PrismaRepository`,
  `@Transactional`, pagination), `events/` (catalogue and bus), `audit/`, `auth/` (`@Public`,
  `@CurrentUser` and the principal types).
- `src/infrastructure`: ports (abstract classes) and their adapters: `EmailSender`,
  `ObjectStorage`, `PushSender`, `RealtimePublisher`, `VerificationCodeStore`, `TokenBlacklist`,
  `RestrictionCache`, `JobLock`, `RateLimiter`; the `VALKEY` and `VALKEY_SUB` clients.
- `src/modules/<feature>`: one directory per feature. Now `health` (the probe, not a feature; see
  Layering) and `realtime`, which so far holds only the `/ws` handshake adapter; it refuses every
  handshake until sessions and the socket gateway exist.

## Layering (every feature module)

controller (`@Endpoint` methods, no logic) → application service (`@Transactional()` use cases,
rule checks, events) → domain policy (pure functions and state tables, no I/O,
`<feature>.policy.ts`) → repository port (abstract class) → Prisma adapter
(`extends PrismaRepository`, uses `this.db`). Modules call each other only through exported
services, never through repositories. Files: `<feature>.controller.ts`, `<feature>.service.ts`,
`<feature>.policy.ts`, `<entity>.repository.ts`, `prisma-<entity>.repository.ts`,
`<feature>.views.ts` (record → contract view).

Health is not a feature module and is the one exception: `HealthController` probes the
infrastructure directly (`PrismaService`, the `VALKEY` client, `ObjectStorage`) and holds that
probe logic itself, with no service, repository or store port in between.

## Conventions

1. **Routes.** Add the route to `routes.ts` in the contracts, then declare the handler with
   `@Endpoint(routes.x)` in a `@Controller()` without a prefix. Read input with `@ValidBody()`,
   `@ValidQuery()`, `@IdParam('id')` (a malformed id becomes the nil UUID, so your lookup answers
   NOT_FOUND) and `@IfMatchVersion()`. Return `EndpointReturn<typeof routes.x>`: the view for
   `data`, a `Page<T>` for `page`, nothing for `none`, a `StreamableFile` for `binary`. The
   interceptor validates the body and query (VALIDATION via `validationErrorBody`), wraps
   `{ data }` / `{ data, page }`, sends 204 without a body, and sets `ETag` from `version` on
   `etag` routes. Use `withStatus(200, x)` only where a route has two success statuses; the only
   other caller is the health probe, which is not a contract route and answers 503 with its report.
2. **Errors.** Throw `notFound`, `forbidden`, `conflict`, `restricted`,
   `validation(msg, fieldErrors)`, `rateLimited(msg, s)`, ... from `common/errors/app-error.ts`
   with the message written in the route comment. The exception filter sends the error envelope
   with the request id; anything that is not an `AppError` becomes UNKNOWN (500) with a generic
   message, and its details go to the log only.
3. **Transactions.** Put `@Transactional()` from `common/persistence/transactional.ts` (never the
   library's) on service methods that write. Repositories use `this.db`, which joins the ambient
   transaction. Use row versions (`version`) or `updateMany({ where: { id, version } })` with a
   count check for optimistic concurrency; throw to roll back.
4. **Repositories.** Port: `export abstract class XRepository`, whose abstract methods return the
   generated Prisma model types (`Promise<XRecord | null>`). Adapter:
   `@Injectable() class PrismaXRepository extends PrismaRepository implements XRepository`. Bind:
   `{ provide: XRepository, useClass: PrismaXRepository }`. Lists: `decodeCursor`, `keysetWhere`,
   `keysetOrderBy`, `toPage`.
5. **Events.** Add an entry to `DomainEventMap` (`common/events/domain-events.ts`; ids only, no
   private text) and publish with `await events.publish(name, payload)` inside the transactional
   method: delivered after commit, dropped on rollback, immediate outside a transaction.
   Subscribers register in `onModuleInit` with `events.subscribe(name, handler)`; a failing handler
   is logged and does not fail the request. Every delivered event is logged with its payload,
   which is one more reason payloads hold ids only.
6. **Ports.** Each external service is a port (an abstract class, also the DI token) with its
   adapter(s) under `infrastructure/<area>/`, bound and exported in `InfrastructureModule` (adapter
   chosen from `AppConfig` when there are several). Email, storage, push and realtime declare their
   port in a file of its own (`email/email-sender.port.ts`, `storage/object-storage.port.ts`,
   `push/push-sender.port.ts`, `realtime/realtime-publisher.port.ts`); the five Valkey-backed ports
   (`VerificationCodeStore`, `TokenBlacklist`, `RestrictionCache`, `JobLock`, `RateLimiter`) are
   declared together with their adapters in `valkey/valkey-stores.ts`. A new service gets its own
   `<port>.port.ts`. Feature code injects the port; unit tests pass a fake.
7. **Audit.** `AuditLogService.record({ action, actorId, targetType, targetId })` inside the same
   transaction, so the entry commits or rolls back with the change.
8. **Callers.** Take the actor with `@CurrentUser() me: Principal`
   (`common/auth/auth.decorators.ts`), never from the body, the query or a header. Mark a handler
   without a contract route that needs no session with `@Public()`. The session guard that
   enforces `routes.x.auth` and `@Public()` comes with accounts and sessions; until then no request
   carries a session.
9. **Origin.** POST, PUT, PATCH and DELETE whose `Origin` (or, without one, `Referer`) is not in
   `APP_ORIGIN` answer FORBIDDEN before any handler runs. Requests with neither header pass
   (they do not come from a browser).
10. **Logging.** `new Logger('Context')`. Never log passwords, codes, tokens, cookies, message
    bodies or meeting places. The access log prints method, path without query string, status,
    time and request id; every response carries the id in `X-Request-Id`.
11. **Tests.** Unit tests live in `test/unit` and use no services. Fake the ports;
    `test/unit/support/http-app.ts` starts the real HTTP pipeline on a random port for controller
    tests, and `test/unit/support/fake-valkey.ts` stands in for the Valkey client.

## Database

`prisma/schema.prisma` describes the whole system at once (users, listings and photos, item
requests, conversations and messages, transactions and exchange arrangements, reviews, reports,
moderation and restrictions, notifications, audit log). Ids are UUIDs and enum values equal the
contract values, so a record's enum field is already the wire value.

- `pnpm --filter @karketplace/api db:deploy` brings an empty database up to date.
- After editing the schema, `db:migrate` writes a new migration under `prisma/migrations`.
- Partial indexes are declared in the schema (`where: raw(...)`). CHECK constraints cannot be
  expressed there, so they are written by hand at the end of the initial migration; Prisma neither
  models nor drops them.
- CI applies the migrations to a fresh PostgreSQL and fails when the migrated database and the
  schema differ.
