/**
 * Compile-time agreement checks; nothing imports this module and nothing in it runs.
 * A failing check is a type error in `pnpm --filter @karketplace/contracts build`.
 */
import type { SERVER_EVENT_TYPES, ServerEventType } from './events.ts';
import { routeUrl, type Route, type RouteQueryInput } from './routes.ts';
import type { PageQuerySchema } from './schemas.ts';

type Assert<T extends true> = T;
type Never<T> = [T] extends [never] ? true : false;

/** Every event type of `ServerEventSchema` is listed in `SERVER_EVENT_TYPES`. */
export type EventTypesListed = Assert<
	Never<Exclude<ServerEventType, (typeof SERVER_EVENT_TYPES)[number]>>
>;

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
