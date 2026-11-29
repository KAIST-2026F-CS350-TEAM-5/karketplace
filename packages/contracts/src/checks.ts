/**
 * Compile-time agreement checks; nothing imports this module and nothing in it runs.
 * A failing check is a type error in `pnpm --filter @karketplace/contracts build`.
 */
import type {
	AUTH_PATHS,
	EmailInput,
	LoginInput,
	RegisterInput,
	ResetPasswordInput,
	VerifyEmailInput
} from './auth.ts';
import type { CurrentUser } from './domain.ts';
import type { SERVER_EVENT_TYPES, ServerEventType } from './events.ts';
import {
	routeUrl,
	type Route,
	type RouteBodyInput,
	type RouteData,
	type RouteQueryInput,
	type Routes
} from './routes.ts';
import type { PageQuerySchema } from './schemas.ts';

type Assert<T extends true> = T;
type Never<T> = [T] extends [never] ? true : false;
/** `A` can be sent where the route body expects `B`. */
type Sendable<A, B> = [A] extends [B] ? true : false;
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;

/** Every event type of `ServerEventSchema` is listed in `SERVER_EVENT_TYPES`. */
export type EventTypesListed = Assert<
	Never<Exclude<ServerEventType, (typeof SERVER_EVENT_TYPES)[number]>>
>;

/* ------------------------------------------------------------------ the web auth client */

type AuthName = keyof typeof AUTH_PATHS;

/** Each `AUTH_PATHS` key names a route whose path is exactly that value. */
export type AuthPathsAreRoutePaths = Assert<
	Never<
		{
			[K in AuthName]: Same<(typeof AUTH_PATHS)[K], Routes[K]['path']> extends true ? never : K;
		}[AuthName]
	>
>;

/** The inputs the web gateway sends are accepted by the route bodies. */
export type AuthBodiesAcceptGatewayInputs = [
	Assert<Sendable<RegisterInput, RouteBodyInput<Routes['register']>>>,
	Assert<Sendable<VerifyEmailInput, RouteBodyInput<Routes['verifyEmail']>>>,
	Assert<Sendable<EmailInput, RouteBodyInput<Routes['resendVerification']>>>,
	Assert<Sendable<LoginInput, RouteBodyInput<Routes['login']>>>,
	Assert<Sendable<EmailInput, RouteBodyInput<Routes['requestPasswordReset']>>>,
	Assert<Sendable<ResetPasswordInput, RouteBodyInput<Routes['resetPassword']>>>
];

/** The data each route answers is what the web gateway reads from it. */
export type AuthResponsesMatchGateway = [
	Assert<Same<RouteData<Routes['register']>, EmailInput>>,
	Assert<Same<RouteData<Routes['verifyEmail']>, null>>,
	Assert<Same<RouteData<Routes['resendVerification']>, { retryAfter: number }>>,
	Assert<Same<RouteData<Routes['login']>, CurrentUser>>,
	Assert<Same<RouteData<Routes['logout']>, null>>,
	Assert<Same<RouteData<Routes['requestPasswordReset']>, null>>,
	Assert<Same<RouteData<Routes['resetPassword']>, null>>,
	Assert<Same<RouteData<Routes['getMe']>, CurrentUser>>
];

/* ------------------------------------------------------------------ routeUrl queries */

/** A list route with a query schema. */
type ListSample = Route<{
	readonly method: 'GET';
	readonly path: '/samples';
	readonly auth: 'user';
	readonly status: 200;
	readonly response: 'page';
	readonly query: typeof PageQuerySchema;
	readonly errors: readonly [];
}>;

/** A route without a query schema. */
type PlainSample = Route<{
	readonly method: 'GET';
	readonly path: '/samples/:id';
	readonly auth: 'user';
	readonly status: 200;
	readonly response: 'data';
	readonly errors: readonly [];
}>;

/**
 * `routeUrl` takes the input of the route's query schema and nothing else. Never called: each
 * line is checked the way a caller would write it.
 */
export function routeUrlCallSites(
	list: ListSample,
	plain: PlainSample,
	typed: RouteQueryInput<ListSample>,
	untyped: Readonly<Record<string, unknown>>
): void {
	routeUrl(list, {});
	routeUrl(list, {}, { limit: 20, cursor: 'next' });
	routeUrl(list, {}, { limit: '20' });
	routeUrl(list, {}, typed);
	routeUrl(plain, { id: 'a' });

	const misspelled = { limt: 20 };
	const extra = { limit: 20, ownerId: 'someone-else' };
	// @ts-expect-error a misspelled filter is refused
	routeUrl(list, {}, { limt: 20 });
	// @ts-expect-error a misspelled filter is refused when it comes from a variable too
	routeUrl(list, {}, misspelled);
	// @ts-expect-error a field the schema does not read is refused
	routeUrl(list, {}, extra);
	// @ts-expect-error a wrong value type is refused
	routeUrl(list, {}, { limit: true });
	// @ts-expect-error an untyped record is not a query
	routeUrl(list, {}, untyped);
	// @ts-expect-error a route without a query schema takes no query
	routeUrl(plain, { id: 'a' }, { limit: 20 });
	// @ts-expect-error a route without a query schema takes no untyped record either
	routeUrl(plain, { id: 'a' }, untyped);
	// @ts-expect-error a path parameter of the template is required
	routeUrl(plain, {});
}
