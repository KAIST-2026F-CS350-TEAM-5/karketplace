/**
 * Parameter decorators for `@Endpoint` handlers.
 *
 * - `@ValidBody()` / `@ValidQuery()`: the route's body / query after Valibot parsing (trimmed,
 *   defaults applied, unknown keys dropped). Type them as `RouteBodyOutput<typeof routes.x>` /
 *   `RouteQueryOutput<typeof routes.x>`.
 * - `@IdParam('id')`: a path id. A malformed id becomes the nil UUID, which matches no row, so the
 *   service answers its own NOT_FOUND message (the contract: a malformed id is NOT_FOUND, never
 *   400 or 500).
 * - `@IfMatchVersion()`: the version from `If-Match` (`"3"`, `W/"3"`, `3`), or `null`.
 * - `@ClientIp()`: the client address, for rate limits (`TRUST_PROXY` decides whether
 *   X-Forwarded-For counts).
 */
import {
	createParamDecorator,
	Param,
	type ExecutionContext,
	type PipeTransform
} from '@nestjs/common';
import { HEADER_IF_MATCH, parseVersionEtag } from '@karketplace/contracts';
import type { Request } from 'express';
import { VALIDATED } from './contract.interceptor.js';

function validated(part: 'body' | 'query') {
	return (_: unknown, context: ExecutionContext): unknown => {
		const input = context.switchToHttp().getRequest<Request>()[VALIDATED];
		if (!input || !(part in input)) {
			throw new Error(
				`@Valid${part === 'body' ? 'Body' : 'Query'}() needs @Endpoint(route) with route.${part}`
			);
		}
		return input[part];
	};
}

export const ValidBody = createParamDecorator(validated('body'));
export const ValidQuery = createParamDecorator(validated('query'));

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const NIL_UUID = '00000000-0000-0000-0000-000000000000';

export function isUuid(value: unknown): value is string {
	return typeof value === 'string' && UUID.test(value);
}

class IdPipe implements PipeTransform<unknown, string> {
	transform(value: unknown): string {
		return isUuid(value) ? value.toLowerCase() : NIL_UUID;
	}
}

export const IdParam = (name: string) => Param(name, new IdPipe());

export const IfMatchVersion = createParamDecorator((_: unknown, context: ExecutionContext) =>
	parseVersionEtag(context.switchToHttp().getRequest<Request>().header(HEADER_IF_MATCH))
);

export const ClientIp = createParamDecorator((_: unknown, context: ExecutionContext): string => {
	const req = context.switchToHttp().getRequest<Request>();
	return req.ip ?? req.socket.remoteAddress ?? 'unknown';
});
