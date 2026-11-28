/**
 * How a contract route becomes a controller method. This is the only way routes are declared:
 *
 *   @Controller()
 *   export class ListingsController {
 *     @Endpoint(routes.updateListing)
 *     update(
 *       @IdParam('id') id: string,
 *       @ValidBody() body: RouteBodyOutput<typeof routes.updateListing>,
 *       @IfMatchVersion() version: number | null
 *     ): Promise<EndpointReturn<typeof routes.updateListing>> { ... }
 *   }
 *
 * `@Endpoint(route)` applies the HTTP method, the path (relative to the global `/api/v1` prefix),
 * the success status, and stores the route so that the `ContractInterceptor`:
 * - validates `route.body` / `route.query` with Valibot before the handler and, on failure, answers
 *   VALIDATION with `validationErrorBody(route, issues)` (route summary + field errors);
 * - hands the parsed output to `@ValidBody()` / `@ValidQuery()`;
 * - wraps the result by `route.response`: `data` → `{ data }`, `page` (return a `Page<T>`) →
 *   `{ data, page: { nextCursor } }`, `none` → 204 without body, `binary` → a `StreamableFile`
 *   passed through; sets `ETag` from the result's `version` when `route.etag`.
 * `route.auth` is for the session guard (it reads the route through `getRouteSpec`), which comes
 * with accounts and sessions.
 * Paths and schemas are never retyped in a controller.
 */
import {
	applyDecorators,
	Delete,
	Get,
	HttpCode,
	Patch,
	Post,
	Put,
	SetMetadata,
	type ExecutionContext,
	type StreamableFile
} from '@nestjs/common';
import type { Reflector } from '@nestjs/core';
import type { HttpMethod, RouteData, RouteSpec } from '@karketplace/contracts';
import type { Page } from '../persistence/pagination.js';
import type { WithStatus } from './with-status.js';

export const ROUTE_SPEC = Symbol('karketplace:route');

const METHOD: Record<HttpMethod, (path: string) => MethodDecorator> = {
	GET: Get,
	POST: Post,
	PUT: Put,
	PATCH: Patch,
	DELETE: Delete
};

export function Endpoint(route: RouteSpec): MethodDecorator {
	return applyDecorators(
		METHOD[route.method](route.path),
		HttpCode(route.status),
		SetMetadata(ROUTE_SPEC, route)
	);
}

/** The contract route of the handler being executed, if it was declared with `@Endpoint`. */
export function getRouteSpec(
	reflector: Reflector,
	context: ExecutionContext
): RouteSpec | undefined {
	return reflector.get<RouteSpec | undefined>(ROUTE_SPEC, context.getHandler());
}

/** The result for route `R` before the envelope: the view, a `Page<T>`, nothing or a file. */
export type EndpointResult<R extends RouteSpec> = R['response'] extends 'page'
	? Page<RouteData<R>>
	: R['response'] extends 'none'
		? void
		: R['response'] extends 'binary'
			? StreamableFile
			: RouteData<R>;

/** What a handler for route `R` returns: its `EndpointResult`, or that with a one-off status. */
export type EndpointReturn<R extends RouteSpec> = EndpointResult<R> | WithStatus<EndpointResult<R>>;
