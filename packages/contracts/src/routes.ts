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
import type {
	AppNotification,
	Id,
	MyActivity,
	PublicProfile,
	Report,
	Review,
	TransactionDetail,
	UnreadCounts
} from './domain.ts';
import type { ServerErrorCode } from './errors.ts';
import { API_PREFIX, type ErrorBody } from './http.ts';
import {
	LiftRestrictionSchema,
	PageQuerySchema,
	ProposalSchema,
	RemoveContentSchema,
	ReportListQuerySchema,
	ReportSchema,
	ResolveReportSchema,
	RestrictionSchema,
	ReviewSchema,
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
