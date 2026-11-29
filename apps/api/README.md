# @karketplace/api

The Karketplace server: NestJS 12 (ESM) with Prisma 7 on PostgreSQL, Valkey and S3-compatible
object storage (RustFS). It will serve REST under `/api/v1` and the WebSocket at `/ws`; the wire
contract is `@karketplace/contracts` (`packages/contracts`). This workspace currently holds the
configuration, the database schema and the persistence helpers that the API modules build on; the
HTTP server itself is not here yet.

## Scripts

Run them with `pnpm --filter @karketplace/api <script>`, or `pnpm test:api` from the root.

| Script        | What it does                                                                    |
| ------------- | ------------------------------------------------------------------------------- |
| `check`       | Generate the Prisma client, then type-check `src`, `test` and the config files. |
| `build`       | Generate the Prisma client, then compile `src` to `dist` with the Nest CLI.     |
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
