/**
 * The route table: one entry per API operation, shared by `apps/api` and `apps/web`.
 *
 * How each side uses an entry:
 * - Web: `routeUrl(routes.getListing, { id })` builds `/api/v1/listings/{id}`; `method` picks the
 *   verb; `body` / `query` say what to send; `response` says how to unwrap (`data` → `{ data }`,
 *   `page` → `{ data, page }` with `page.nextCursor`, `none` → 204 means `null`).
 * - API: paths are Nest-style `:param` templates relative to the global `api/v1` prefix; `body`
 *   and `query` are the schemas the request is checked against; `status` is the success code;
 *   `validationErrorBody(route, issues)` builds the 400 body; `errors` lists the codes the handler
 *   may raise.
 *
 * Common to every route (not repeated beside each entry):
 * - Any route may answer `UNKNOWN` (500). `auth: 'user'` routes answer `UNAUTHENTICATED` without a
 *   valid session cookie; `auth: 'admin'` routes also answer `FORBIDDEN` ("Only administrators can
 *   use moderation tools.") for students. Unsafe methods with a foreign `Origin` get `FORBIDDEN`.
 * - The acting user always comes from the session, never from the body.
 * - A path id that does not name a visible record (including a malformed id) answers `NOT_FOUND`,
 *   never 400 or 500.
 * - Schema validation runs before the handler, so a `VALIDATION` answer can come before checks
 *   that need the database (for example `RESTRICTED`). Field rules are in `schemas.ts`.
 * - "Guard X" means: if an active Restriction with scope X or ALL covers the actor, answer
 *   `RESTRICTED` with "Your account is restricted from {scope wording}{ until <end>}. Reason:
 *   {reason}". "Guard REVIEW_OR_REPORT" is blocked only by scope ALL.
 *
 * Each feature adds its entries to the table together with its API module.
 */
import type * as v from 'valibot';
import { AUTH_PATHS, type EvaluationPasswordReset, type EvaluationRegistration } from './auth.ts';
import type {
	AppNotification,
	ConversationDetail,
	ConversationSummary,
	CurrentUser,
	Id,
	ItemRequest,
	Listing,
	Message,
	MyActivity,
	NotificationPreferences,
	PublicProfile,
	Report,
	Review,
	TransactionDetail,
	UnreadCounts
} from './domain.ts';
import type { ServerErrorCode } from './errors.ts';
import { API_PREFIX, type ErrorBody } from './http.ts';
import { IMAGE_UPLOAD_FIELD } from './limits.ts';
import type { UploadedImage } from './listing.ts';
import {
	EmailSchema,
	LiftRestrictionSchema,
	ListingSchema,
	ListingSearchQuerySchema,
	LoginSchema,
	NotificationPreferencesSchema,
	OpenListingConversationSchema,
	PageQuerySchema,
	ProposalSchema,
	RegisterSchema,
	RemoveContentSchema,
	ReportListQuerySchema,
	ReportSchema,
	RequestListQuerySchema,
	RequestResponseSchema,
	RequestSchema,
	ResetPasswordSchema,
	ResolveReportSchema,
	RestrictionSchema,
	ReviewSchema,
	SendMessageSchema,
	VerifyEmailSchema,
	toFieldErrors,
	type IssueLike
} from './schemas.ts';

/* ------------------------------------------------------------------ route model */

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

/**
 * - `public`: no session needed (sign-up and sign-in flows).
 * - `optional`: works with or without a session (logout).
 * - `user`: a signed-in, verified account (student or administrator).
 * - `admin`: a signed-in administrator.
 */
export type RouteAuth = 'public' | 'optional' | 'user' | 'admin';

/**
 * How the success body looks:
 * - `data`: `{ data: T }`.
 * - `page`: `{ data: T[], page: { nextCursor } }`; T is the item type.
 * - `none`: 204, no body; the gateway resolves `null`.
 * - `binary`: raw bytes with their own content type (images).
 */
export type ResponseKind = 'data' | 'page' | 'none' | 'binary';

export type AnySchema = v.GenericSchema;

export interface RouteValidation {
	/**
	 * The `message` of a VALIDATION answer when `fieldErrors` is true. When `fieldErrors` is false
	 * the message is the first issue's message and no `fieldErrors` are sent (the screen shows a
	 * toast instead of field messages).
	 */
	message: string;
	fieldErrors: boolean;
	/** Field-error key renames for forms whose field is named differently from the input. */
	fieldErrorAliases?: Readonly<Record<string, string>>;
}

export interface RouteSpec {
	readonly method: HttpMethod;
	/** Nest-style template relative to `API_PREFIX`, e.g. `/listings/:id`. */
	readonly path: `/${string}`;
	readonly auth: RouteAuth;
	/** Success status. */
	readonly status: 200 | 201 | 204;
	readonly response: ResponseKind;
	/** JSON body schema (input = what the web sends, output = what the handler receives). */
	readonly body?: AnySchema;
	/** Query-string schema. */
	readonly query?: AnySchema;
	/** Multipart field that carries the file, for upload routes. */
	readonly multipart?: string;
	/** The request must send `If-Match: "<version>"` (see `versionEtag`). */
	readonly ifMatch?: boolean;
	/** The response sets `ETag: "<version>"` of the returned record. */
	readonly etag?: boolean;
	readonly validation?: RouteValidation;
	/** Codes this route raises besides the common ones described at the top of this file. */
	readonly errors: readonly ServerErrorCode[];
}

declare const responseData: unique symbol;

/** A route spec tagged with its response data type (the item type for `page` routes). */
export type Route<S extends RouteSpec = RouteSpec, T = unknown> = S & {
	readonly [responseData]?: T;
};

/** Tag a spec with its response type: `route<Listing>()({ ... })`. */
function route<T>() {
	return <const S extends RouteSpec>(spec: S): Route<S, T> => spec as Route<S, T>;
}

/* ------------------------------------------------------------------ type helpers */

type ParamNames<P extends string> = P extends `${string}:${infer Name}/${infer Rest}`
	? Name | ParamNames<`/${Rest}`>
	: P extends `${string}:${infer Name}`
		? Name
		: never;

/** `{ id: string }` for `/listings/:id`; `{}` for a path without parameters. */
export type PathParams<P extends string> = { [K in ParamNames<P>]: string };

/** Response data type of a route (item type for `page` routes; `null` for `none`). */
export type RouteData<R> = R extends { readonly [responseData]?: infer T } ? T : never;

/** What the web gateway resolves for a route after unwrapping and paging. */
export type RouteResult<R extends RouteSpec> = R['response'] extends 'page'
	? RouteData<R>[]
	: R['response'] extends 'none'
		? null
		: RouteData<R>;

/** Body the web sends. */
export type RouteBodyInput<R extends RouteSpec> = R['body'] extends AnySchema
	? v.InferInput<R['body']>
	: never;
/** Body the API handler receives after validation. */
export type RouteBodyOutput<R extends RouteSpec> = R['body'] extends AnySchema
	? v.InferOutput<R['body']>
	: never;
/** Query the web sends (before string conversion). */
export type RouteQueryInput<R extends RouteSpec> = R['query'] extends AnySchema
	? v.InferInput<R['query']>
	: never;
/** Query the API handler receives after validation. */
export type RouteQueryOutput<R extends RouteSpec> = R['query'] extends AnySchema
	? v.InferOutput<R['query']>
	: never;

/* ------------------------------------------------------------------ the table */

const CHECK_FIELDS = 'Check the highlighted fields.';

export const routes = {
	/* =============================================================== authentication */

	/**
	 * register(input) → `{ email }` (the normalized address to verify).
	 * - Schema: name trimmed, 2–50 chars; email trimmed, lower-cased, KAIST domain; password 8+
	 *   chars, at most 72 bytes.
	 * - Email that already has an account, verified or still PENDING → DUPLICATE_EMAIL "An account
	 *   with this email already exists. Sign in instead." fieldErrors `{ email: "This email is
	 *   already registered." }`; nothing changes and no code is sent (a PENDING student asks for a
	 *   new code with resendVerification).
	 * - Otherwise create a PENDING STUDENT account and issue a 6-digit code (10 min) through the
	 *   email port (Account Email); the 60-second resend interval starts. The code is never
	 *   returned or logged outside the logging email adapter.
	 * - RATE_LIMITED "Too many attempts. Try again in N minutes." ("N seconds" under a minute, with
	 *   `retryAfter` and a `Retry-After` header) once sign-ups from one client or for one address
	 *   exceed their hourly budget. The other auth routes word their budgets the same way.
	 */
	register: route<{ email: string }>()({
		method: 'POST',
		path: '/auth/register',
		auth: 'public',
		status: 201,
		response: 'data',
		body: RegisterSchema,
		validation: { message: CHECK_FIELDS, fieldErrors: true },
		errors: ['VALIDATION', 'DUPLICATE_EMAIL', 'RATE_LIMITED']
	}),

	/** Register a test identity with an on-screen signup code. */
	registerEvaluation: route<EvaluationRegistration>()({
		method: 'POST',
		path: AUTH_PATHS.registerEvaluation,
		auth: 'public',
		status: 201,
		response: 'data',
		body: RegisterSchema,
		validation: { message: CHECK_FIELDS, fieldErrors: true },
		errors: ['VALIDATION', 'NOT_FOUND', 'DUPLICATE_EMAIL', 'RATE_LIMITED']
	}),

	/**
	 * verifyEmail(email, code) → null. Does not sign the user in.
	 * - Schema: code is 6 digits after trimming ("The code has 6 digits."); summary "Enter the
	 *   6-digit code.".
	 * - No account for the email → NOT_FOUND "No pending registration for this email. Sign up
	 *   first." fieldErrors `{ email: "No pending registration for this email." }`.
	 * - Account already ACTIVE → success, no change.
	 * - Each submission uses one of the code's 5 attempts, counted before the code is compared, so
	 *   at most 5 are ever compared, also when many arrive at once.
	 * - Code older than 10 minutes, or its 5 attempts used → EXPIRED_CODE "This code has expired.
	 *   Request a new code." fieldErrors `{ code: "Code expired." }`.
	 * - Wrong code → INVALID_CODE "That code is not correct. N attempts left." (or "Too many
	 *   incorrect attempts. Request a new code." when none are left) fieldErrors
	 *   `{ code: "Incorrect code." }`.
	 * - Right code → account ACTIVE, `verifiedAt` now, code consumed.
	 */
	verifyEmail: route<null>()({
		method: 'POST',
		path: '/auth/verify-email',
		auth: 'public',
		status: 204,
		response: 'none',
		body: VerifyEmailSchema,
		validation: { message: 'Enter the 6-digit code.', fieldErrors: true },
		errors: ['VALIDATION', 'NOT_FOUND', 'EXPIRED_CODE', 'INVALID_CODE']
	}),

	/**
	 * resendVerification(email) → `{ retryAfter: 60 }` (seconds until the next resend).
	 * - No PENDING account for the email → NOT_FOUND "No pending registration for this email."
	 *   fieldErrors `{ email: "No pending registration for this email." }`.
	 * - Less than 60 s since the last code → RATE_LIMITED "You can request another code in N
	 *   seconds." with `retryAfter: N` and a `Retry-After` header.
	 * - Otherwise issue a new code (the previous one stops working), reset attempts, email it.
	 * - Too many resends from one client → RATE_LIMITED "Too many attempts. Try again in N
	 *   minutes.".
	 */
	resendVerification: route<{ retryAfter: number }>()({
		method: 'POST',
		path: '/auth/resend-code',
		auth: 'public',
		status: 200,
		response: 'data',
		body: EmailSchema,
		validation: { message: CHECK_FIELDS, fieldErrors: true },
		errors: ['VALIDATION', 'NOT_FOUND', 'RATE_LIMITED']
	}),

	/**
	 * login(input) → CurrentUser, and sets the `access_token` cookie (JWE, 30 days, HttpOnly,
	 * SameSite=Lax).
	 * - Schema: email and password present ("Enter your email." / "Enter your password."); summary
	 *   "Enter your email and password.".
	 * - Unknown email or wrong password → INVALID_CREDENTIALS "Email or password is incorrect."
	 *   (no field errors, same answer for both).
	 * - Right password but account PENDING → UNVERIFIED "Verify your email before signing in."
	 * - A restricted (even suspended) account can sign in; restrictions limit actions, not sessions.
	 * - RATE_LIMITED "Too many attempts. Try again in N minutes." once attempts from one client or
	 *   for one address exceed their 15-minute budget; a successful sign-in clears the address's
	 *   count.
	 */
	login: route<CurrentUser>()({
		method: 'POST',
		path: '/auth/login',
		auth: 'public',
		status: 200,
		response: 'data',
		body: LoginSchema,
		validation: { message: 'Enter your email and password.', fieldErrors: true },
		errors: ['VALIDATION', 'INVALID_CREDENTIALS', 'UNVERIFIED', 'RATE_LIMITED']
	}),

	/**
	 * logout() → null. Always succeeds, with or without a session, and clears the cookie.
	 * - With a valid session: puts the token's `jti` on the Valkey blacklist until it would have
	 *   expired, so the same token is refused from then on, and publishes `session.revoked`.
	 */
	logout: route<null>()({
		method: 'POST',
		path: '/auth/logout',
		auth: 'optional',
		status: 204,
		response: 'none',
		errors: []
	}),

	/**
	 * requestPasswordReset(email) → null.
	 * - Schema: KAIST email; summary "Use your KAIST email address." fieldErrors `{ email: "Use
	 *   your KAIST email address ending in kaist.ac.kr." }`.
	 * - Same 204 whether or not an account exists (no account enumeration).
	 * - For an ACTIVE account: issue a 6-digit reset code (10 min, 5 attempts) and send it as an
	 *   Account Email. Within 60 s of the previous reset code, or when one client has asked too
	 *   often, nothing is sent (still 204).
	 */
	requestPasswordReset: route<null>()({
		method: 'POST',
		path: '/auth/request-password-reset',
		auth: 'public',
		status: 204,
		response: 'none',
		body: EmailSchema,
		validation: { message: 'Use your KAIST email address.', fieldErrors: true },
		errors: ['VALIDATION']
	}),

	/**
	 * requestEvaluationPasswordReset(email) → { email, resetCode }. Answers only while
	 * `PUBLIC_EVALUATION_SIGNUP` is on; otherwise NOT_FOUND "Evaluation password reset is
	 * unavailable.".
	 * - Schema: the KAIST address the evaluator signs in with, as for requestPasswordReset.
	 * - Unless the address belongs to no account of its own and leads to an ACTIVE evaluation
	 *   account → NOT_FOUND "No evaluation account uses this address." fieldErrors `{ email }`
	 *   with the same text. Ordinary accounts reset with requestPasswordReset's emailed code; their
	 *   codes are never returned.
	 * - Issues a 6-digit reset code (10 min, 5 attempts) for the evaluation account's generated
	 *   address and returns both, to show on screen and to send to resetPassword. Nothing is
	 *   emailed.
	 * - Within 60 s of that account's previous reset code → RATE_LIMITED "You can request another
	 *   code in N seconds."; more than 30 requests from one client in an hour → RATE_LIMITED "Too
	 *   many attempts. Try again in N minutes.".
	 */
	requestEvaluationPasswordReset: route<EvaluationPasswordReset>()({
		method: 'POST',
		path: AUTH_PATHS.requestEvaluationPasswordReset,
		auth: 'public',
		status: 200,
		response: 'data',
		body: EmailSchema,
		validation: { message: 'Use your KAIST email address.', fieldErrors: true },
		errors: ['VALIDATION', 'NOT_FOUND', 'RATE_LIMITED']
	}),

	/**
	 * resetPassword(input) → null. Does not sign the user in.
	 * - Schema: email a KAIST address or an evaluation account's generated address, code 6 digits
	 *   ("Enter the 6-digit code."), password 8+ chars, ≤ 72 bytes.
	 * - Each submission uses one of the code's 5 attempts, counted before the code is compared.
	 * - No outstanding reset code for the email, older than 10 minutes, or its 5 attempts used →
	 *   EXPIRED_CODE "This reset code has expired. Request a new one." fieldErrors `{ code: "Code
	 *   expired." }`.
	 * - Wrong code → INVALID_CODE "That code is not correct." fieldErrors `{ code: "Incorrect
	 *   code." }`.
	 * - Right code → store the new bcrypt hash, consume the code and raise the account's
	 *   `tokenVersion`, so every session issued before the reset is refused.
	 * - Too many submissions from one client → RATE_LIMITED "Too many attempts. Try again in N
	 *   minutes.".
	 */
	resetPassword: route<null>()({
		method: 'POST',
		path: '/auth/reset-password',
		auth: 'public',
		status: 204,
		response: 'none',
		body: ResetPasswordSchema,
		validation: { message: CHECK_FIELDS, fieldErrors: true },
		errors: ['VALIDATION', 'EXPIRED_CODE', 'INVALID_CODE', 'RATE_LIMITED']
	}),

	/**
	 * Session restore (the web gateway's `hydrate`) → CurrentUser with only the restrictions in
	 * force now. UNAUTHENTICATED means "anonymous", not an error to show.
	 */
	getMe: route<CurrentUser>()({
		method: 'GET',
		path: '/me',
		auth: 'user',
		status: 200,
		response: 'data',
		errors: ['UNAUTHENTICATED']
	}),

	/* =============================================================== listings */

	/**
	 * searchListings(query) → Listing[] (paged).
	 * - Only AVAILABLE and RESERVED listings (completed and removed ones are never shown, BR-05).
	 * - `q`: case-insensitive substring of the title or of the description.
	 * - `category`, `condition`, `exchangeType`: exact match.
	 * - `minPrice` / `maxPrice`: inclusive; a GIVEAWAY counts as price 0.
	 * - `sort`: `newest` (createdAt desc, default), `priceAsc`, `priceDesc` (GIVEAWAY = 0); ties
	 *   broken by id ascending so the cursor order is stable. A cursor is valid only with the sort
	 *   it was issued for.
	 * - A bad query or cursor answers VALIDATION with the first issue's message and no field errors.
	 */
	searchListings: route<Listing>()({
		method: 'GET',
		path: '/listings',
		auth: 'user',
		status: 200,
		response: 'page',
		query: ListingSearchQuerySchema,
		validation: { message: 'Check the search filters.', fieldErrors: false },
		errors: ['VALIDATION']
	}),

	/**
	 * getListing(id) → Listing, with `ETag`.
	 * - Missing → NOT_FOUND "This listing does not exist."
	 * - REMOVED and the actor is neither the owner nor an administrator → NOT_FOUND "This listing
	 *   was removed and is no longer available." COMPLETED listings stay readable.
	 */
	getListing: route<Listing>()({
		method: 'GET',
		path: '/listings/:id',
		auth: 'user',
		status: 200,
		response: 'data',
		etag: true,
		errors: ['NOT_FOUND']
	}),

	/**
	 * uploadImage(file) → UploadedImage `{ id, url }`; `url` is `/api/v1/images/{id}`.
	 * - While 8 uploads are in progress on the server, another is refused before its body is read
	 *   → RATE_LIMITED "Too many photos are being uploaded right now. Try again in 5 seconds." with
	 *   `retryAfter: 5` and a `Retry-After` header.
	 * - multipart/form-data, one file in field `file`. No file → VALIDATION "Choose a photo to
	 *   upload."
	 * - Larger than 10 MB → VALIDATION "{file name}: the file is larger than 10 MB." The file is
	 *   read before the guard below, so this answer comes first.
	 * - Guard POST_CONTENT.
	 * - Not a JPEG, PNG or WebP image → VALIDATION "{file name}: use a JPEG, PNG or WebP image."
	 * - Declared as one of those but not decodable → VALIDATION "{file name}: this file could not
	 *   be read as an image." (all three: message only, no field errors).
	 * - Re-encoded to WebP, long side ≤ 2048 px, metadata stripped, stored in the private bucket.
	 *   The upload is visible only to its uploader until a listing of theirs uses it.
	 * - STORAGE_FULL if object storage refuses the write.
	 */
	uploadImage: route<UploadedImage>()({
		method: 'POST',
		path: '/uploads/images',
		auth: 'user',
		status: 201,
		response: 'data',
		multipart: IMAGE_UPLOAD_FIELD,
		errors: ['RATE_LIMITED', 'VALIDATION', 'RESTRICTED', 'STORAGE_FULL']
	}),

	/**
	 * Image bytes for `ListingImage.url` / `UploadedImage.url` (not a gateway method; `<img>` loads
	 * it with the session cookie). The stored type (`image/webp`), `Cache-Control: private,
	 * max-age=300`, `X-Content-Type-Options: nosniff`.
	 * - Missing → NOT_FOUND "This photo does not exist." An upload no listing uses is visible only
	 *   to its uploader. An image of a REMOVED listing is visible only to its owner and
	 *   administrators.
	 */
	getImage: route<ArrayBuffer>()({
		method: 'GET',
		path: '/images/:id',
		auth: 'user',
		status: 200,
		response: 'binary',
		errors: ['NOT_FOUND']
	}),

	/**
	 * createListing(input) → Listing (AVAILABLE, version 1, `completedExternally: false`), with
	 * `ETag`.
	 * - Guard POST_CONTENT.
	 * - Schema: see `ListingSchema` (title ≤ 80, description ≤ 2000, price whole won 1–10,000,000
	 *   for SALE and forced to null for GIVEAWAY, 1–7 images).
	 * - Every image id must be an upload of this actor that no listing uses; otherwise VALIDATION
	 *   fieldErrors `{ images: "One or more photos have not finished uploading." }` and nothing is
	 *   stored.
	 * - Image `alt` defaults to the title when blank; `position` is the array index.
	 * - VALIDATION summary: "Some details are missing or invalid. The listing was not published."
	 */
	createListing: route<Listing>()({
		method: 'POST',
		path: '/listings',
		auth: 'user',
		status: 201,
		response: 'data',
		etag: true,
		body: ListingSchema,
		validation: {
			message: 'Some details are missing or invalid. The listing was not published.',
			fieldErrors: true
		},
		errors: ['VALIDATION', 'RESTRICTED']
	}),

	/**
	 * updateListing(id, input, version) → Listing (version + 1), with `ETag`.
	 * - Sends the whole `ListingInput` (PATCH replaces every editable field) and
	 *   `If-Match: "<version the form loaded>"`.
	 * - Missing → NOT_FOUND "This listing does not exist."; REMOVED and not the actor's →
	 *   NOT_FOUND "This listing was removed and is no longer available."
	 * - Not the owner → FORBIDDEN "Only the owner can edit this listing."
	 * - Guard POST_CONTENT.
	 * - COMPLETED or REMOVED → CONFLICT "A completed listing can no longer be edited." / "A removed
	 *   listing can no longer be edited." (AVAILABLE and RESERVED can be edited.)
	 * - `If-Match` missing or not the current version → CONFLICT "This listing changed since you
	 *   opened it. Your edits are kept; review the latest version and save again."
	 * - Images may keep ids already on this listing and add new uploads of the actor; anything else
	 *   → VALIDATION `{ images: "One or more photos have not finished uploading." }` and nothing
	 *   changes. Images left out are detached and can never be attached again.
	 */
	updateListing: route<Listing>()({
		method: 'PATCH',
		path: '/listings/:id',
		auth: 'user',
		status: 200,
		response: 'data',
		ifMatch: true,
		etag: true,
		body: ListingSchema,
		validation: {
			message: 'Some details are missing or invalid. The listing was not published.',
			fieldErrors: true
		},
		errors: ['VALIDATION', 'NOT_FOUND', 'FORBIDDEN', 'RESTRICTED', 'CONFLICT']
	}),

	/**
	 * removeListing(id) → Listing (REMOVED, version + 1). Logical delete; no `If-Match`.
	 * - Missing → NOT_FOUND "This listing does not exist."; REMOVED and not the actor's →
	 *   NOT_FOUND "This listing was removed and is no longer available."
	 * - Not the owner → FORBIDDEN "Only the owner can remove this listing."
	 * - Already REMOVED → CONFLICT "This listing is already removed."
	 * - Changed by another request while this one ran → CONFLICT "This listing changed in the
	 *   meantime. Reload it and try again."
	 * - No restriction guard: an owner under any restriction may still take a listing down.
	 * - Open exchanges of the listing (PROPOSED and AGREED transactions) are canceled with the
	 *   reason "The listing was removed by its owner."
	 */
	removeListing: route<Listing>()({
		method: 'DELETE',
		path: '/listings/:id',
		auth: 'user',
		status: 200,
		response: 'data',
		etag: true,
		errors: ['NOT_FOUND', 'FORBIDDEN', 'CONFLICT']
	}),

	/**
	 * completeListingExternally(id) → Listing (COMPLETED, `completedExternally: true`, version + 1).
	 * External Completion: no transaction and no review right.
	 * - Missing → NOT_FOUND "This listing does not exist."; REMOVED and not the actor's →
	 *   NOT_FOUND "This listing was removed and is no longer available."
	 * - Not the owner → FORBIDDEN "Only the owner can close this listing."
	 * - RESERVED, or an AGREED exchange exists → CONFLICT "This listing is reserved. Complete or
	 *   cancel the exchange instead."
	 * - Any other non-AVAILABLE status → CONFLICT "Only available listings can be marked completed."
	 * - Changed by another request while this one ran → CONFLICT "This listing changed in the
	 *   meantime. Reload it and try again."
	 * - No restriction guard: like removal, it only takes the listing off the market, so an owner
	 *   under any restriction may still do it.
	 * - Open (PROPOSED) exchanges of the listing are canceled with the reason "The owner marked the
	 *   item as exchanged elsewhere."
	 */
	completeListingExternally: route<Listing>()({
		method: 'POST',
		path: '/listings/:id/complete-external',
		auth: 'user',
		status: 200,
		response: 'data',
		etag: true,
		errors: ['NOT_FOUND', 'FORBIDDEN', 'CONFLICT']
	}),

	/* =============================================================== item requests */

	/**
	 * listRequests(query) → ItemRequest[] (paged): ACTIVE requests only.
	 * - A request whose deadline day (Korea time) has ended counts as CANCELED with
	 *   `closeReason: EXPIRED` in every read and every change from then on, so it is not listed.
	 * - `q`: case-insensitive substring of the title or of the description (`%` and `_` are literal).
	 * - `category`, `desiredCondition`: exact match. A request without a category (or without a
	 *   desired condition) matches no value of that filter; it shows only when the filter is absent.
	 * - `sort`: `newest` (createdAt desc, default); `deadline` (soonest deadline first, requests
	 *   without one last); `budgetDesc` (highest `maxPrice` first, requests without one last).
	 *   Ties fall back to createdAt desc, then id ascending, so the cursor order is stable. A cursor
	 *   is valid only with the sort it was issued for.
	 * - A bad query or cursor answers VALIDATION with the first issue's message and no field errors.
	 */
	listRequests: route<ItemRequest>()({
		method: 'GET',
		path: '/requests',
		auth: 'user',
		status: 200,
		response: 'page',
		query: RequestListQuerySchema,
		validation: { message: 'Check the list options.', fieldErrors: false },
		errors: ['VALIDATION']
	}),

	/**
	 * getRequest(id) → ItemRequest in any status (an expired one reads as CANCELED / EXPIRED).
	 * - Missing → NOT_FOUND "This request does not exist."
	 * - REMOVED and the actor is neither the requester nor an administrator → NOT_FOUND "This
	 *   request was removed and is no longer available."
	 */
	getRequest: route<ItemRequest>()({
		method: 'GET',
		path: '/requests/:id',
		auth: 'user',
		status: 200,
		response: 'data',
		errors: ['NOT_FOUND']
	}),

	/**
	 * createRequest(input) → ItemRequest (ACTIVE, `closeReason: null`).
	 * - Guard POST_CONTENT.
	 * - Schema: see `RequestSchema` (description required, ≤ 1000; title ≤ 80, blank → null;
	 *   budget whole won 0–10,000,000; deadline a `yyyy-mm-dd` calendar date, today or later in
	 *   Korea).
	 */
	createRequest: route<ItemRequest>()({
		method: 'POST',
		path: '/requests',
		auth: 'user',
		status: 201,
		response: 'data',
		body: RequestSchema,
		validation: { message: CHECK_FIELDS, fieldErrors: true },
		errors: ['VALIDATION', 'RESTRICTED']
	}),

	/**
	 * updateRequest(id, input) → ItemRequest, still ACTIVE. Sends the whole `RequestInput` (PATCH
	 * replaces every editable field); no version check.
	 * - Missing → NOT_FOUND "This request does not exist."; REMOVED and hidden from the actor as
	 *   in getRequest → NOT_FOUND "This request was removed and is no longer available."
	 * - Not the requester → FORBIDDEN "Only the requester can edit this request."
	 * - Not ACTIVE → CONFLICT "This request is already {fulfilled|canceled|removed}.", or "This
	 *   request has expired." once its deadline day has ended (CANCELED / EXPIRED).
	 * - Guard POST_CONTENT. Schema as createRequest.
	 */
	updateRequest: route<ItemRequest>()({
		method: 'PATCH',
		path: '/requests/:id',
		auth: 'user',
		status: 200,
		response: 'data',
		body: RequestSchema,
		validation: { message: CHECK_FIELDS, fieldErrors: true },
		errors: ['VALIDATION', 'NOT_FOUND', 'FORBIDDEN', 'CONFLICT', 'RESTRICTED']
	}),

	/**
	 * fulfillRequest(id) → ItemRequest (FULFILLED, `closeReason: FULFILLED_BY_OWNER`). The requester
	 * closes the request by hand; a request never has a transaction.
	 * - Missing, or REMOVED and hidden from the actor → NOT_FOUND as getRequest.
	 * - Not the requester → FORBIDDEN "Only the requester can close this request."
	 * - Not ACTIVE → CONFLICT "This request is already {fulfilled|canceled|removed}.", or "This
	 *   request has expired." once its deadline day has ended (CANCELED / EXPIRED).
	 * - No restriction guard: closing only takes the request off the board, so a requester under
	 *   any restriction, ALL included, may still do it.
	 */
	fulfillRequest: route<ItemRequest>()({
		method: 'POST',
		path: '/requests/:id/fulfill',
		auth: 'user',
		status: 200,
		response: 'data',
		errors: ['NOT_FOUND', 'FORBIDDEN', 'CONFLICT']
	}),

	/**
	 * cancelRequest(id) → ItemRequest (CANCELED, `closeReason: CANCELED_BY_OWNER`).
	 * - Missing, or REMOVED and hidden from the actor → NOT_FOUND as getRequest.
	 * - Not the requester → FORBIDDEN "Only the requester can cancel this request."
	 * - Not ACTIVE → CONFLICT "This request is already {fulfilled|canceled|removed}.", or "This
	 *   request has expired." once its deadline day has ended (CANCELED / EXPIRED).
	 * - No restriction guard: like fulfilling, a requester under any restriction may still do it.
	 */
	cancelRequest: route<ItemRequest>()({
		method: 'POST',
		path: '/requests/:id/cancel',
		auth: 'user',
		status: 200,
		response: 'data',
		errors: ['NOT_FOUND', 'FORBIDDEN', 'CONFLICT']
	}),

	/**
	 * removeRequest(id) → ItemRequest (REMOVED, `closeReason: REMOVED`). Logical delete, allowed
	 * from any status except REMOVED.
	 * - Missing, or REMOVED and hidden from the actor → NOT_FOUND as getRequest.
	 * - Not the requester → FORBIDDEN "Only the requester can delete this request."
	 * - Already REMOVED → CONFLICT "This request is already removed."
	 * - No restriction guard: a requester under any restriction, ALL included, may still take a
	 *   request down.
	 */
	removeRequest: route<ItemRequest>()({
		method: 'DELETE',
		path: '/requests/:id',
		auth: 'user',
		status: 200,
		response: 'data',
		errors: ['NOT_FOUND', 'FORBIDDEN', 'CONFLICT']
	}),

	/** Creates or reuses a conversation and stores the response in the same transaction. */
	respondToRequest: route<{ conversationId: Id }>()({
		method: 'POST',
		path: '/requests/:id/responses',
		auth: 'user',
		status: 201,
		response: 'data',
		body: RequestResponseSchema,
		validation: { message: 'Write a short message to the requester.', fieldErrors: true },
		errors: ['VALIDATION', 'NOT_FOUND', 'FORBIDDEN', 'CONFLICT', 'RESTRICTED']
	}),

	/* =============================================================== conversations */

	/** Only the caller's conversations, newest activity first, with their unread counts. */
	listConversations: route<ConversationSummary>()({
		method: 'GET',
		path: '/conversations',
		auth: 'user',
		status: 200,
		response: 'page',
		query: PageQuerySchema,
		validation: { message: 'Check the list options.', fieldErrors: false },
		errors: ['VALIDATION']
	}),

	/** Opens a conversation on an available listing or returns an existing one with 200. */
	openListingConversation: route<{ conversationId: Id }>()({
		method: 'POST',
		path: '/conversations',
		auth: 'user',
		status: 201,
		response: 'data',
		body: OpenListingConversationSchema,
		validation: { message: 'Choose a listing.', fieldErrors: false },
		errors: ['VALIDATION', 'NOT_FOUND', 'FORBIDDEN', 'CONFLICT', 'RESTRICTED']
	}),

	/** Participant-only conversation and its message history in sequence order. */
	getConversation: route<ConversationDetail>()({
		method: 'GET',
		path: '/conversations/:id',
		auth: 'user',
		status: 200,
		response: 'data',
		errors: ['NOT_FOUND']
	}),

	/** Moves the caller's read position forward. Repeating the operation is safe. */
	markConversationRead: route<null>()({
		method: 'PUT',
		path: '/conversations/:id/read',
		auth: 'user',
		status: 204,
		response: 'none',
		errors: ['NOT_FOUND']
	}),

	/** Appends to an unlocked conversation or returns the sender's previously stored message. */
	sendMessage: route<Message>()({
		method: 'POST',
		path: '/conversations/:id/messages',
		auth: 'user',
		status: 201,
		response: 'data',
		body: SendMessageSchema,
		validation: { message: 'Write a message first.', fieldErrors: false },
		errors: ['VALIDATION', 'NOT_FOUND', 'RESTRICTED', 'CONFLICT']
	}),

	proposeExchange: route<TransactionDetail>()({
		method: 'POST',
		path: '/conversations/:id/proposals',
		auth: 'user',
		status: 201,
		response: 'data',
		etag: true,
		body: ProposalSchema,
		validation: { message: 'Check the proposal details.', fieldErrors: true },
		errors: ['VALIDATION', 'NOT_FOUND', 'RESTRICTED', 'CONFLICT']
	}),
	acceptProposal: route<TransactionDetail>()({
		method: 'POST',
		path: '/arrangements/:id/accept',
		auth: 'user',
		status: 200,
		response: 'data',
		etag: true,
		errors: ['NOT_FOUND', 'FORBIDDEN', 'RESTRICTED', 'CONFLICT']
	}),
	rejectProposal: route<TransactionDetail>()({
		method: 'POST',
		path: '/arrangements/:id/reject',
		auth: 'user',
		status: 200,
		response: 'data',
		etag: true,
		errors: ['NOT_FOUND', 'FORBIDDEN', 'CONFLICT']
	}),
	withdrawProposal: route<TransactionDetail>()({
		method: 'POST',
		path: '/arrangements/:id/withdraw',
		auth: 'user',
		status: 200,
		response: 'data',
		etag: true,
		errors: ['NOT_FOUND', 'FORBIDDEN', 'CONFLICT']
	}),
	cancelTransaction: route<TransactionDetail>()({
		method: 'POST',
		path: '/transactions/:id/cancel',
		auth: 'user',
		status: 200,
		response: 'data',
		etag: true,
		errors: ['NOT_FOUND', 'CONFLICT']
	}),
	confirmTransactionCompletion: route<TransactionDetail>()({
		method: 'PUT',
		path: '/transactions/:id/completion-confirmations/me',
		auth: 'user',
		status: 200,
		response: 'data',
		etag: true,
		errors: ['NOT_FOUND', 'FORBIDDEN', 'RESTRICTED', 'CONFLICT']
	}),
	getMyActivity: route<MyActivity>()({
		method: 'GET',
		path: '/me/activity',
		auth: 'user',
		status: 200,
		response: 'data',
		errors: []
	}),
	createReview: route<Review>()({
		method: 'POST',
		path: '/transactions/:id/reviews',
		auth: 'user',
		status: 201,
		response: 'data',
		body: ReviewSchema,
		validation: { message: 'Check the review.', fieldErrors: true },
		errors: ['VALIDATION', 'NOT_FOUND', 'FORBIDDEN', 'RESTRICTED', 'CONFLICT']
	}),
	deleteReview: route<null>()({
		method: 'DELETE',
		path: '/reviews/:id',
		auth: 'user',
		status: 204,
		response: 'none',
		errors: ['NOT_FOUND', 'FORBIDDEN']
	}),
	getProfile: route<PublicProfile>()({
		method: 'GET',
		path: '/users/:id',
		auth: 'user',
		status: 200,
		response: 'data',
		errors: ['NOT_FOUND']
	}),
	listUserReviews: route<Review>()({
		method: 'GET',
		path: '/users/:id/reviews',
		auth: 'user',
		status: 200,
		response: 'page',
		query: PageQuerySchema,
		validation: { message: 'Check the list options.', fieldErrors: false },
		errors: ['VALIDATION']
	}),
	getTransaction: route<TransactionDetail>()({
		method: 'GET',
		path: '/transactions/:id',
		auth: 'user',
		status: 200,
		response: 'data',
		etag: true,
		errors: ['NOT_FOUND']
	}),
	listNotifications: route<AppNotification>()({
		method: 'GET',
		path: '/notifications',
		auth: 'user',
		status: 200,
		response: 'page',
		query: PageQuerySchema,
		validation: { message: 'Check the list options.', fieldErrors: false },
		errors: ['VALIDATION']
	}),
	markNotificationRead: route<null>()({
		method: 'PUT',
		path: '/notifications/:id/read',
		auth: 'user',
		status: 204,
		response: 'none',
		errors: ['NOT_FOUND']
	}),
	markAllNotificationsRead: route<null>()({
		method: 'POST',
		path: '/notifications/read-all',
		auth: 'user',
		status: 204,
		response: 'none',
		errors: []
	}),
	getNotificationPreferences: route<NotificationPreferences>()({
		method: 'GET',
		path: '/me/notification-preferences',
		auth: 'user',
		status: 200,
		response: 'data',
		errors: []
	}),
	updateNotificationPreferences: route<NotificationPreferences>()({
		method: 'PUT',
		path: '/me/notification-preferences',
		auth: 'user',
		status: 200,
		response: 'data',
		body: NotificationPreferencesSchema,
		validation: { message: CHECK_FIELDS, fieldErrors: true },
		errors: ['VALIDATION']
	}),
	getUnreadCounts: route<UnreadCounts>()({
		method: 'GET',
		path: '/me/unread-counts',
		auth: 'user',
		status: 200,
		response: 'data',
		errors: []
	}),
	createReport: route<{ id: Id }>()({
		method: 'POST',
		path: '/reports',
		auth: 'user',
		status: 201,
		response: 'data',
		body: ReportSchema,
		validation: { message: 'Check the report.', fieldErrors: true },
		errors: ['VALIDATION', 'RESTRICTED', 'NOT_FOUND', 'CONFLICT']
	}),
	listReports: route<Report>()({
		method: 'GET',
		path: '/admin/reports',
		auth: 'admin',
		status: 200,
		response: 'page',
		query: ReportListQuerySchema,
		validation: { message: 'Check the list options.', fieldErrors: false },
		errors: ['VALIDATION', 'FORBIDDEN']
	}),
	getReport: route<Report>()({
		method: 'GET',
		path: '/admin/reports/:id',
		auth: 'admin',
		status: 200,
		response: 'data',
		errors: ['FORBIDDEN', 'NOT_FOUND']
	}),
	moderateRemoveContent: route<Report>()({
		method: 'POST',
		path: '/admin/reports/:id/remove-content',
		auth: 'admin',
		status: 200,
		response: 'data',
		body: RemoveContentSchema,
		validation: { message: 'Add a short note for the record.', fieldErrors: true },
		errors: ['VALIDATION', 'FORBIDDEN', 'NOT_FOUND', 'CONFLICT']
	}),
	moderateRestrict: route<Report>()({
		method: 'POST',
		path: '/admin/reports/:id/restrictions',
		auth: 'admin',
		status: 200,
		response: 'data',
		body: RestrictionSchema,
		validation: { message: CHECK_FIELDS, fieldErrors: true },
		errors: ['VALIDATION', 'FORBIDDEN', 'NOT_FOUND', 'CONFLICT']
	}),
	moderateLiftRestriction: route<Report>()({
		method: 'POST',
		path: '/admin/reports/:reportId/restrictions/:restrictionId/lift',
		auth: 'admin',
		status: 200,
		response: 'data',
		body: LiftRestrictionSchema,
		validation: { message: CHECK_FIELDS, fieldErrors: true },
		errors: ['VALIDATION', 'FORBIDDEN', 'NOT_FOUND', 'CONFLICT']
	}),
	resolveReport: route<Report>()({
		method: 'POST',
		path: '/admin/reports/:id/resolve',
		auth: 'admin',
		status: 200,
		response: 'data',
		body: ResolveReportSchema,
		validation: { message: 'Add a resolution note.', fieldErrors: true },
		errors: ['VALIDATION', 'FORBIDDEN', 'NOT_FOUND', 'CONFLICT']
	})
} as const;

export type Routes = typeof routes;
export type RouteName = keyof Routes;
export type ProposalInput = RouteBodyInput<Routes['proposeExchange']>;
export type ReviewInput = RouteBodyInput<Routes['createReview']>;
export type ReportInput = RouteBodyInput<Routes['createReport']>;
export type RestrictionInput = RouteBodyInput<Routes['moderateRestrict']>;

/* ------------------------------------------------------------------ helpers */

/** Fill a path template: `buildPath(routes.getListing, { id: 'x' })` → `/listings/x`. */
export function buildPath<R extends RouteSpec>(
	route: R,
	params: PathParams<R['path']>
): `/${string}` {
	const values = params as Record<string, string>;
	const rest = route.path.slice(1).replace(/:([A-Za-z0-9_]+)/g, (_, name: string) => {
		const value = values[name];
		if (value === undefined || value === '') throw new Error(`Missing path parameter "${name}"`);
		return encodeURIComponent(value);
	});
	return `/${rest}`;
}

/** Serialize a query object; `undefined`, `null` and `''` are left out. */
export function buildQueryString(query: Readonly<Record<string, unknown>> | undefined): string {
	if (!query) return '';
	const search = new URLSearchParams();
	for (const [key, value] of Object.entries(query)) {
		if (value === undefined || value === null || value === '') continue;
		search.append(key, String(value));
	}
	const text = search.toString();
	return text ? `?${text}` : '';
}

/** A `Q` that is an `Allowed` and has no key `Allowed` lacks. */
type Exactly<Allowed, Q> = Allowed & Q & { readonly [K in Exclude<keyof Q, keyof Allowed>]: never };

/**
 * Full same-origin URL: `/api/v1` + filled path + query string. `query` is the input of the
 * route's query schema: a field the schema does not read, a value of the wrong type or an untyped
 * record is a type error, and a route without a query schema takes no query.
 */
export function routeUrl<R extends RouteSpec, Q = RouteQueryInput<R>>(
	route: R,
	params: PathParams<R['path']>,
	query?: Exactly<RouteQueryInput<R>, Q>
): string {
	return `${API_PREFIX}${buildPath(route, params)}${buildQueryString(query as Record<string, unknown> | undefined)}`;
}

/**
 * The 400 body for a request that failed its route's schema. With `validation.fieldErrors` the
 * message is the route summary and `fieldErrors` holds the first issue per field; without, the
 * message is the first issue's message.
 */
export function validationErrorBody(
	route: Pick<RouteSpec, 'validation'>,
	issues: readonly IssueLike[],
	requestId?: string
): ErrorBody {
	const config = route.validation;
	const first = issues[0]?.message ?? CHECK_FIELDS;
	const fieldErrors = toFieldErrors(issues, config?.fieldErrorAliases);
	const withFields = (config?.fieldErrors ?? true) && Object.keys(fieldErrors).length > 0;
	return {
		code: 'VALIDATION',
		message: withFields ? (config?.message ?? CHECK_FIELDS) : first,
		...(withFields ? { fieldErrors } : {}),
		...(requestId ? { requestId } : {})
	};
}
