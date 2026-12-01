# @karketplace/api

The Karketplace server: NestJS 12 (ESM) with Prisma 7 on PostgreSQL, Valkey and S3-compatible
object storage (RustFS). REST lives under `/api/v1` and the WebSocket endpoint is `/ws`; the wire
contract is `@karketplace/contracts` (`packages/contracts`): routes, schemas, envelopes, error codes
and socket events. The API currently has its request pipeline, the domain event bus, the ports to
the external services, `GET /api/v1/health`, accounts (registration with email verification,
sessions, password reset, `GET /api/v1/me`), listings with their photos (upload, publish, edit,
remove, External Completion, search) and item requests (post, edit, fulfill, cancel, remove, the
board with its filters and sorts); the other feature modules are added one at a time.

## Run

The API needs PostgreSQL, Valkey and an S3-compatible store reachable at the addresses in `.env`.
The repository's compose stack provides them (see "Run the stack" in the root README). From the
repository root, with the stack's own `.env` (`cp .env.example .env` there), start only those three
and publish them on the localhost ports `.env.example` here expects (5432, 6379, 9000):

```sh
docker compose -f compose.yaml -f compose.dev.yaml up -d postgres valkey rustfs
# or: podman-compose -f compose.yaml -f compose.dev.yaml up -d postgres valkey rustfs
```

`compose.dev.yaml` only adds those port mappings; the data stays in the stack's named volumes. To
try the API without Node.js and pnpm, run the whole stack instead: it builds this package's
production image (`Dockerfile`), applies the migrations and serves the API behind the stack's
proxy at `http://localhost:8080/api/v1`.

1. `cp .env.example .env` (in `apps/api`) and change the addresses if your services differ.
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

## Accounts

Sign-up needs a `.kaist.ac.kr` address and a password of 8 characters to 72 bytes. With
`EMAIL_SENDER=log` the verification and reset codes are read from the API log, where the whole
email is printed (`LOG [Email] To: …`); they are never in a response. In the compose stack that
log is `docker compose logs api` (or `podman-compose logs api`). From a shell, against
`pnpm api:dev` (for the stack, set `api=http://localhost:8080/api/v1`, its proxy; curl sends no
`Origin`, which the origin check lets through; a browser page must be on an `APP_ORIGIN`):

```sh
api=http://localhost:3001/api/v1
json='content-type: application/json'
curl -i -X POST $api/auth/register -H "$json" \
  -d '{"name":"Kim Student","email":"kim@kaist.ac.kr","password":"long enough"}'
# 201; the 6-digit code is in the API log
curl -i -X POST $api/auth/verify-email -H "$json" -d '{"email":"kim@kaist.ac.kr","code":"123456"}'
curl -i -c cookies.txt -X POST $api/auth/login -H "$json" \
  -d '{"email":"kim@kaist.ac.kr","password":"long enough"}'
curl -i -b cookies.txt $api/me
curl -i -b cookies.txt -X POST $api/auth/logout
```

- An address registers once: signing up again with it, verified or not, answers DUPLICATE_EMAIL
  and changes nothing. A student who lost the code asks for a new one; one who forgot the
  password verifies first, then resets it.
- A code is valid for 10 minutes and 5 attempts, each counted before the code is compared (so
  guesses sent at once use them up too). `POST /auth/resend-code` sends a new verification code
  once 60 seconds have passed since the last one (the first comes with sign-up); the old code
  stops working. Verifying does not sign in.
- `POST /auth/request-password-reset` answers 204 for any address and emails a code only to an
  active account; `POST /auth/reset-password` with `{ email, code, password }` sets the new
  password and ends every session of the account.
- Sign-in, sign-up, resend and reset are rate limited per client address (sign-in and sign-up
  also per email) in Valkey; over the limit they answer RATE_LIMITED with `Retry-After`, except a
  reset request, which still answers 204 and sends nothing. Behind a reverse proxy set
  `TRUST_PROXY=true`, or every client counts as the proxy. The compose stack reaches the API only
  through its proxy and sets it `true`.
- Administrators: after `pnpm --filter @karketplace/api build`, run
  `pnpm --filter @karketplace/api admin:grant kim@kaist.ac.kr`; in the compose stack, whose image
  has the build, `docker compose exec api npm run admin:grant -- kim@kaist.ac.kr`. Only a verified
  account can be granted the role, and nothing in the HTTP API can grant it. The role is read from
  the database on every request, so an open session becomes an administrator at once.

**Sessions.** Signing in sets the `access_token` cookie: HttpOnly, SameSite=Lax, 30 days, Path
`PUBLIC_BASE_PATH` or `/`, and `Secure` when `COOKIE_SECURE=true` (keep it `false` only for plain
HTTP on localhost). Its value is a JWE (`dir` + `A256GCM`) encrypted with `JWE_SECRET`, 32 random
bytes in base64url, carrying the user id, a token id, the account's `tokenVersion` and the expiry;
it is never renewed. Every request that reads a session decrypts the token, checks that its id is
not on the Valkey blacklist (sign-out puts it there until the token would have expired), that the
account is active and verified, and that `tokenVersion` still matches (a password reset raises
it). A new `JWE_SECRET` ends every session and every outstanding code, whose stored hash is keyed
from it. Every sign-out is also recorded in PostgreSQL, as an `auth.logout` audit entry for the
token id. While Valkey cannot be reached, that record takes the place of the blacklist, with a
warning in the log, so a signed-out token stays refused and a password reset still ends every
session. The `/auth/*` routes, which all use Valkey (rate limits, codes, the blacklist), answer an
error meanwhile.

## Listings and photos

A listing is published the way the web editor does it: each photo is uploaded on its own, then
the listing names the uploads in display order. With the cookie jar from above:

```sh
curl -i -b cookies.txt -F file=@lamp.jpg $api/uploads/images
# 201 {"data":{"id":"<photo id>","url":"/api/v1/images/<photo id>"}}
curl -i -b cookies.txt -X POST $api/listings -H "$json" -d '{"title":"Desk lamp",
  "category":"ELECTRONICS","description":"Bright and adjustable.","condition":"USED",
  "exchangeType":"SALE","price":12000,"images":[{"id":"<photo id>","alt":""}]}'
# 201 with ETag: "1"
curl -i -b cookies.txt "$api/listings?q=lamp&maxPrice=20000&sort=priceAsc"
curl -i -b cookies.txt -X PATCH $api/listings/<listing id> -H "$json" -H 'If-Match: "1"' -d '…'
curl -b cookies.txt -o lamp.webp $api/images/<photo id>
```

- **Uploads.** `POST /uploads/images` takes `multipart/form-data` with one file in the field
  `file`, at most 10 MB. The file is read into memory and refused as soon as it passes the limit,
  with the file name in the message. The bytes decide, not the declared type: JPEG, PNG and WebP
  are accepted, anything else (or more than 50 million pixels) is refused. sharp re-encodes every
  photo to WebP with the EXIF orientation applied, the long side scaled down to 2048 px and no
  metadata kept (no EXIF, location or XMP), and stores it in the `S3_BUCKET` bucket under
  `images/<uuid>.webp`, with a `ListingImage` row owned by the uploader. A refused upload stores
  nothing; when the store refuses the write the answer is STORAGE_FULL, and when the row cannot
  be written the object is deleted again. The compose stack's proxy accepts bodies up to 12 MB on
  `/api/*` and answers a larger one with its own empty 413.
- **Uploads at once.** Each upload in progress holds its file in memory while sharp decodes it,
  so one API process takes at most 8 at a time (`images/upload-slots.ts`, measured against the
  1 GiB memory limit of `deploy/k3s/api.yaml`). Another is refused before its body is read, with
  RATE_LIMITED, `Retry-After: 5` and "Too many photos are being uploaded right now. Try again in
  5 seconds." An upload frees its place when it is stored, refused or fails, or when its
  connection closes before the whole file arrived; once the file has arrived, the place stays
  taken until the photo has been processed, even if the browser has gone.
- **Reading a photo.** `GET /images/:id` sends the stored bytes to a signed-in student (the
  browser sends the session cookie with `<img>`): `image/webp`, `Cache-Control: private,
  max-age=300`, `X-Content-Type-Options: nosniff`. An upload no listing uses is shown only to its
  uploader and a photo of a REMOVED listing only to the listing's owner and administrators;
  anyone else gets NOT_FOUND.
- **Photos of a listing.** A listing has 1 to 7 photos (`images: [{ id, alt }]` in display order;
  a blank `alt` becomes the title). Each is an upload of the author that no listing uses or, on an
  edit, one already on this listing; anything else answers VALIDATION `{ images: … }` and the
  create or edit is rolled back as a whole. A photo an edit leaves out is detached and can never
  be attached again. Unused and detached uploads stay in the bucket: nothing deletes them yet
  (SDD 5.3.3 has a scheduled job delete them after 24 hours; the jobs are not part of the API yet).
- **Versions.** A listing's `version` starts at 1 and grows with every change, status changes
  included; single-listing answers also send it as `ETag: "<version>"`. `PATCH /listings/:id`
  sends the whole `ListingInput` with `If-Match: "<version it loaded>"`: a missing or older
  version answers CONFLICT and changes nothing, so of two edits made from the same version only
  the first is saved. Removing and External Completion take no `If-Match`; one that another
  change gets to first while it runs answers CONFLICT "This listing changed in the meantime.
  Reload it and try again." and changes nothing.
- **Status.** `listings/listing.policy.ts` holds SDD 5.5.1 as a table. The owner edits an
  AVAILABLE or RESERVED listing, removes any listing that is not REMOVED yet (`DELETE`, a logical
  delete) and marks an AVAILABLE one completed outside Karketplace
  (`POST /listings/:id/complete-external`, `completedExternally: true`). Anyone else gets
  FORBIDDEN, or NOT_FOUND for a REMOVED listing, which only its owner and administrators can
  read. The other moves of SDD 5.5.1 (reserving, releasing and completing through an exchange,
  and an administrator's removal) are `ListingStateService.reserve` / `release` / `complete` /
  `removeByAdmin`; no HTTP route calls them yet. The owner's removals and External Completions
  are audited (`listing.removed`, `listing.completedExternally`), and so is `removeByAdmin`
  (`listing.removedByAdmin`); `reserve`, `release` and `complete` write no audit entry. Every
  change publishes `listing.changed`, and a status change `listing.statusChanged` too.
- **Search.** `GET /listings` lists AVAILABLE and RESERVED listings only. `q` matches the title
  or the description (case-insensitive; `%` and `_` are literal), `category`, `condition` and
  `exchangeType` match exactly, `minPrice` and `maxPrice` are inclusive with a giveaway at 0, and
  `sort` is `newest` (the default), `priceAsc` or `priceDesc`, ties by id. A page holds `limit`
  listings (20 by default, at most 100); `page.nextCursor` continues the same search and is
  refused (VALIDATION) under another sort or when altered.
- **Restrictions.** POST_CONTENT (or ALL) blocks uploading, publishing and editing with
  RESTRICTED. Removing a listing and External Completion stay allowed under any restriction,
  ALL included: both only take a listing off the market. An upload over the size limit is
  refused before the restriction is checked.
- **Lifecycle hooks.** What a removal or an External Completion means for records other modules
  keep about the listing (in SDD 5.5.1, cancelling its open exchanges) goes through the port
  `ListingLifecycleHooks` (`listings/listing-lifecycle.hooks.ts`), so the listings module never
  imports those modules. A module that keeps such records implements it and binds it once with
  `ListingLifecycle.bind` in its `onModuleInit`. No module does yet, so
  `NoopListingLifecycleHooks` answers (nothing to cancel, nothing agreed). The hooks run inside
  the listing's transaction, so a hook that throws rolls the change back.

## Item requests

A student who needs something nobody has listed posts an item request, and other students browse
the request board. With the cookie jar from above:

```sh
curl -i -b cookies.txt -X POST $api/requests -H "$json" -d '{"title":"Physics textbook",
  "description":"Used, for PHYS101.","category":"BOOKS","maxPrice":15000,
  "desiredCondition":"USED","deadline":"2026-12-24"}'
# 201 {"data":{"id":"<request id>",…,"status":"ACTIVE","closeReason":null,…}}
curl -i -b cookies.txt "$api/requests?q=physics&category=BOOKS&sort=deadline"
curl -i -b cookies.txt -X PATCH $api/requests/<request id> -H "$json" -d '…'
curl -i -b cookies.txt -X POST $api/requests/<request id>/fulfill
curl -i -b cookies.txt -X DELETE $api/requests/<request id>
```

- **Fields.** Only `description` is required (at most 1000 characters). `title` (at most 80; a
  blank one is none), `category`, `maxPrice` (whole won, 0 to 10,000,000), `desiredCondition` and
  `deadline` are optional. A deadline is a calendar date `yyyy-mm-dd` in Korea time, today or
  later by the server's clock when the request arrives; there is no latest date. An edit
  (`PATCH /requests/:id`) sends the whole `RequestInput` and takes no `If-Match`.
- **Deadline.** A request whose deadline day has ended in Korea counts as CANCELED with
  `closeReason: EXPIRED` from midnight on: every read shows it that way, the board leaves it out,
  and an edit, fulfillment or cancellation answers CONFLICT "This request has expired."; it can
  only be removed. Its row keeps saying ACTIVE until `RequestStateService.expireOverdue` writes the
  change down, which nothing runs on a schedule yet.
- **Status.** `requests/request.policy.ts` holds SDD 5.5.1 as a table. The requester edits an
  ACTIVE request, marks it fulfilled (`POST /requests/:id/fulfill`) or canceled
  (`POST /requests/:id/cancel`), and removes it in any status but REMOVED (`DELETE`, a logical
  delete). A change its status does not allow answers CONFLICT naming that status ("This request
  is already fulfilled.", or "This request has expired."). Anyone else gets FORBIDDEN,
  administrators included; for a REMOVED request other students get NOT_FOUND instead, since only
  its requester and administrators can read it. An administrator's removal is
  `RequestStateService.removeByAdmin`, which no route calls yet. A change by a student or an
  administrator locks the request's row (`SELECT … FOR UPDATE`) and checks the status again under
  the lock, so of two changes at once the second sees what the first did; `expireOverdue` is one
  conditional update of the rows still stored ACTIVE (see convention 3). Removals are audited
  (`request.removed`, `request.removedByAdmin`); every change publishes `request.changed`, a status
  change `request.statusChanged` too, and an expiry `request.expired`.
- **Board.** `GET /requests` lists ACTIVE requests whose deadline has not passed. `q` matches the
  title or the description (case-insensitive; `%` and `_` are literal); `category` and
  `desiredCondition` match exactly, and a request without that field matches no value of the
  filter. `sort` is `newest` (the default), `deadline` (soonest first) or `budgetDesc` (highest
  `maxPrice` first), requests without a deadline or budget last, ties newest first, then by id. A
  page holds `limit` requests (20 by default, at most 100); `page.nextCursor` continues the same
  board and is refused under another sort.
- **Restrictions.** POST_CONTENT (or ALL) blocks posting and editing with RESTRICTED. Fulfilling,
  canceling and removing stay allowed under any restriction, ALL included: they only take a
  request off the board.
- **Responses.** The web client's response form posts to `POST /requests/:id/responses`, which
  opens or reuses the conversation with the requester (see Conversations and messages below).

## Conversations and messages

Verified users can open a private conversation from a listing or respond to an active item request.
Opening a listing conversation returns 201 on creation and 200 when the same pair already has one.
A request response creates or reuses the conversation and appends its first or subsequent message in
one transaction.

| Method and path                  | Behavior                                                                                 |
| -------------------------------- | ---------------------------------------------------------------------------------------- |
| GET /conversations               | The caller's conversations, newest activity first, with unread counts and keyset paging. |
| POST /conversations              | Open a listing conversation with a listing identifier.                                   |
| GET /conversations/:id           | Participant-only details and messages in sequence order.                                 |
| POST /conversations/:id/messages | Append text and advance the sender's read position.                                      |
| PUT /conversations/:id/read      | Advance the caller's read position with an idempotent update.                            |
| POST /requests/:id/responses     | Contact the requester with a message and return the conversation identifier.             |

A send may carry a `clientMessageId` (a UUID the client keeps for its retries). A retry with the id
of a message the sender already stored returns that message and stores nothing; the same id from
the other participant answers CONFLICT, and the unique index on `(conversationId, clientMessageId)`
backs this up.

Conversation and message reads use the session identity and return only participant names and IDs.
Inactive subjects stay readable by participants while new messages are locked. A communication
restriction blocks sends by the affected student or messages to the affected counterpart. Domain
events carry identifiers and are delivered after the database transaction commits.

## Exchanges and activity

Listing conversation participants can propose a future meeting and respond to proposals. The first
acceptance reserves the listing and closes competing proposals in the same transaction. Canceling
a reservation releases its listing when it is still reserved, and removing a listing or completing
it externally closes the corresponding pending exchanges.

| Method and path                                   | Behavior                                                        |
| ------------------------------------------------- | --------------------------------------------------------------- |
| POST /conversations/:id/proposals                 | Propose a meeting or a change to an existing agreement.         |
| POST /arrangements/:id/accept                     | Accept the pending proposal as its recipient.                   |
| POST /arrangements/:id/reject                     | Decline the pending proposal as its recipient.                  |
| POST /arrangements/:id/withdraw                   | Withdraw the pending proposal as its proposer.                  |
| GET /transactions/:id                             | Return the participant-only transaction and meeting history.    |
| POST /transactions/:id/cancel                     | Cancel the exchange as a participant.                           |
| PUT /transactions/:id/completion-confirmations/me | Record the caller's own confirmation.                           |
| GET /me/activity                                  | Return the caller's listings, requests and transaction history. |

The first completion confirmation keeps the reservation in place; the second completes both the
exchange and its listing. Repeating an already recorded confirmation returns the current version.
The exchange module exports an expiry service for the scheduled jobs to close elapsed proposals
and reservations overdue by more than 24 hours.

## Reviews and profiles

Each participant may review the other once the exchange is completed. A review includes a
one-to-five-star rating and an optional short comment. The API derives the recipient and their
seller or buyer role from the transaction.

| Method and path                | Behavior                                                             |
| ------------------------------ | -------------------------------------------------------------------- |
| POST /transactions/:id/reviews | Create one review by the caller for the other participant.           |
| DELETE /reviews/:id            | Let the reviewer soft-delete their own review.                       |
| GET /users/:id                 | Return public profile fields and separate seller and buyer averages. |
| GET /users/:id/reviews         | Page through the person's non-deleted reviews.                       |

Soft-deleted reviews disappear from profiles and averages immediately. The retention service
purges their content after seven days and preserves the submission record so the one-review rule
continues to hold.

## Reports, notifications and realtime

Signed-in accounts submit reports through `POST /reports` against a listing, request or user.
Administrators review the queue at `/admin/reports` and record actions to remove content, impose
or lift restrictions, and resolve reports.

The inbox at `/notifications` is populated by committed changes. Opening a conversation clears
its unread messages and notifications. `/me/unread-counts` supplies the badge totals, and
`/me/notification-preferences` stores the optional push preference. The `/ws` connection uses
the same origin and current session cookie as the API, and Valkey relays events across API replicas.

## Maintenance and evaluation data

The API schedules the following jobs in Asia/Seoul. Each job takes a shared Valkey lock. Set
`JOBS_ENABLED=false` in the API process if you run them from an external scheduler.

| Job                  | Schedule                               |
| -------------------- | -------------------------------------- |
| `exchange-overdue`   | Every five minutes                     |
| `request-expiry`     | Seven minutes past each hour and 00:01 |
| `review-purge`       | Daily at 03:30                         |
| `image-cleanup`      | Daily at 04:00                         |
| `restriction-expiry` | Every minute                           |

After building the API, run one job with `pnpm --filter @karketplace/api job:run <name>`. In
Compose, use `docker compose exec api npm run job:run -- <name>`. Exit codes are 0 for a completed
run, 2 when another runner holds the lock, and 1 for a failure or invalid job name.

To populate a separate evaluation database, set `DEMO_SEED=true`, set `DEMO_PASSWORD` to the
password you will give evaluators, and use `EMAIL_SENDER=log`. Run
`pnpm --filter @karketplace/api seed` from a built checkout or run `npm run seed` inside the API
container with those settings. The command creates `demo-admin@kaist.ac.kr` and the
`demo-alice`, `demo-bob` and `demo-dana` student accounts on the same domain. It also populates
listings, photos, requests and conversations. Repeat the command with the same password to resume
the same dataset.

## Scripts

Run them with `pnpm --filter @karketplace/api <script>`, or `pnpm test:api` from the root.

| Script             | What it does                                                                             |
| ------------------ | ---------------------------------------------------------------------------------------- |
| `start:dev`        | Generate the Prisma client, then run the API from `src` with reload (`.env`).            |
| `build`            | Generate the Prisma client, then compile `src` to `dist` with the Nest CLI.              |
| `start`            | Run the compiled API from `dist` (needs `build` and the contracts build).                |
| `check`            | Generate the Prisma client, then type-check `src`, `test` and the config files.          |
| `test`             | Unit tests (`test/unit/**/*.spec.ts`, Vitest); no database or other services.            |
| `test:watch`       | The same in watch mode.                                                                  |
| `test:integration` | Integration tests (`test/integration/**/*.spec.ts`) on PostgreSQL (`TEST_DATABASE_URL`). |
| `test:db:up`       | Start the throwaway PostgreSQL of `compose.test.yaml` on port 55432.                     |
| `test:db:down`     | Stop it; its data is gone.                                                               |
| `db:generate`      | Generate the Prisma client into `src/generated/prisma` (not committed).                  |
| `db:deploy`        | Apply the pending migrations to `DATABASE_URL`.                                          |
| `db:migrate`       | Create a migration from changes to `prisma/schema.prisma` and apply it.                  |
| `admin:grant`      | `admin:grant <email>` makes a verified account an administrator; needs `build`.          |

The integration tests need a PostgreSQL. Locally, `test:db:up` starts one in Docker on port 55432,
`pnpm test:api:integration` from the root applies the migrations to it and runs the suites, and
`test:db:down` removes it. They cover what the unit tests' in-memory stand-ins cannot: message
order under concurrent sends, the unread queries, the advisory lock on opening a conversation and
the item request row lock. CI runs them against its PostgreSQL service after the migration checks.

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
  Layering); `users` (accounts, the restriction policy and its cache, `GET /me`, the `admin:grant`
  command in `cli/`); `auth` (registration, verification codes, sessions, password hashing and
  reset, rate limits, the global `AuthGuard` and the `/ws` handshake check); `images` (uploads and
  how many run at once, re-encoding with sharp, attaching photos to listings, `GET /images/:id`);
  `listings` (create, edit, search and status transitions); `requests` (the board, edits and
  deadlines); `conversations`, `exchange` and `reviews`; `moderation` and `notifications`;
  `realtime` (the authenticated `/ws` gateway); and `jobs` (scheduled maintenance).

## Layering (every feature module)

controller (`@Endpoint` methods, no logic) → application service (`@Transactional()` use cases,
rule checks, events) → domain policy (pure functions and state tables, no I/O,
`<feature>.policy.ts`) → repository port (abstract class) → Prisma adapter
(`extends PrismaRepository`, uses `this.db`). Modules call each other only through exported
services, never through repositories; a service file may re-export the record type and the pure
rules its callers need (`users.service.ts` re-exports `UserRecord` and `canSignIn`).

Files: `<feature>.controller.ts`, `<feature>.service.ts`, `<feature>.policy.ts`,
`<entity>.repository.ts`, `prisma-<entity>.repository.ts`, `<feature>.views.ts` (record →
contract view). A feature with several resources or use cases splits them by name instead: one
controller per resource (`me.controller.ts`), one service per use case (`registration.service.ts`,
`password-reset.service.ts`, `session.service.ts`, `accounts.service.ts`), one policy per topic
(`restriction.policy.ts`). Other files are named after the one thing they hold
(`auth.guard.ts`, `password-hasher.ts`, `verification-codes.ts`).

Health is not a feature module and is the one exception: `HealthController` probes the
infrastructure directly (`PrismaService`, the `VALKEY` client, `ObjectStorage`) and holds that
probe logic itself, with no service, repository or store port in between.

## Conventions

1. **Routes.** Add the route to `routes.ts` in the contracts, then declare the handler with
   `@Endpoint(routes.x)` in a `@Controller()` without a prefix. Read input with `@ValidBody()`,
   `@ValidQuery()`, `@IdParam('id')` (a malformed id becomes the nil UUID, so your lookup answers
   NOT_FOUND), `@IfMatchVersion()` and `@ClientIp()` (the address rate limits count). Return `EndpointReturn<typeof routes.x>`: the view for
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
   transaction; throw to roll back. Keep two changes at once from overwriting each other in one
   of three ways:
   - a row version (`version`), written with `updateMany({ where: { id, version } })` and a count
     check: for a record the client edits from a copy it loaded and sends back with `If-Match`
     (listings);
   - a conditional `updateMany` whose `where` holds everything the change requires, with a count
     check (or `updateManyAndReturn` and the rows it returns): for a change decided by column
     values alone (attaching a photo, expiring item requests);
   - a row lock: `SELECT … FOR UPDATE` through `$queryRaw` first, then read the row, decide in
     code and `update`: for a record without a version column whose change is decided by rules
     the database cannot express (item requests: who acts, the effective state at the deadline,
     restrictions).
4. **Repositories.** Port: `export abstract class XRepository`, whose abstract methods return the
   generated Prisma model types (`Promise<XRecord | null>`); where a column's type is not the one
   the domain uses, the record has the domain's type there and only the adapter converts it (an
   item request's `DATE` deadline is an `IsoDate`, `yyyy-mm-dd`). Adapter:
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
8. **Callers.** Every route is private by default. The global `AuthGuard` enforces
   `routes.x.auth`: `public` reads no session, `optional` attaches one if present, `user` needs an
   active, verified account (else UNAUTHENTICATED) and `admin` also role ADMIN, read from the
   database (else FORBIDDEN). A handler without a contract route needs a session unless it is
   marked `@Public()`; `@AdminOnly()` raises any handler to administrators; neither lowers a
   contract route's rule. Take the actor with `@CurrentUser() me: Principal`
   (`common/auth/auth.decorators.ts`), never from the body, the query or a header.
   Restrictions: import `UsersModule`, inject `RestrictionPolicy` and call
   `await restrictions.assertAllowed(me.id, 'POST_CONTENT')` before a guarded action (also
   `COMMUNICATE`, `TRANSACT`, `REVIEW_OR_REPORT`; scope ALL blocks all of them), which answers
   RESTRICTED. A restricted account keeps its session. Code that writes a restriction calls
   `restrictionsChanged(userId)`.
9. **Origin.** POST, PUT, PATCH and DELETE whose `Origin` (or, without one, `Referer`) is not in
   `APP_ORIGIN` answer FORBIDDEN before any handler runs. Requests with neither header pass
   (they do not come from a browser).
10. **Logging.** `new Logger('Context')`. Never log passwords, codes, tokens, cookies, message
    bodies or meeting places. The access log prints method, path without query string, status,
    time and request id; every response carries the id in `X-Request-Id`.
11. **Tests.** Unit tests live in `test/unit` and use no services. Fake the ports;
    `test/unit/support/http-app.ts` starts the real HTTP pipeline on a random port for controller
    tests and `test/unit/support/http-client.ts` calls it (`cookieFor`, `caller`, `error`),
    `test/unit/support/fake-valkey.ts` stands in for the Valkey client, and
    `test/unit/support/accounts.ts` wires the users and auth services over in-memory fakes
    (`MemoryUsers` replaces the repository port). The images, listings and item request tests
    keep their real Prisma adapters instead, so their queries are tested too:
    `test/unit/support/listings.ts` wires the images and listings services over `MemoryDatabase`
    and `test/unit/support/requests.ts` the request services over `RequestDatabase`. Both extend
    `MemoryPrisma` (`test/unit/support/memory-app.ts`), a stand-in for `PrismaService` whose
    tables are `MemoryTable`s (`test/unit/support/memory-table.ts`), the audit log among them, and
    whose `$transaction` restores its tables when it throws; `startMemoryApp` there runs
    `@Transactional()` over it, and `principalOf` and `failure` serve the tests. A `MemoryTable`
    answers the query shapes those adapters send (filters, LIKE with escapes, ordering with nulls,
    keyset pages, `select`/`include`, `update` by id, conditional `updateMany` and
    `updateManyAndReturn`, a declared `@updatedAt` column) and throws on any shape it does not
    know; `RequestDatabase` also answers the request row lock without locking anything. What
    PostgreSQL itself decides (column types and ranges, constraints and foreign keys, collations,
    row locks and isolation) is not modelled, so unit tests cannot show it. Keep one Nest app open
    at a time in a test file: nestjs-cls holds its plugin state in a process-wide singleton, so
    closing one app breaks another that is still running.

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
