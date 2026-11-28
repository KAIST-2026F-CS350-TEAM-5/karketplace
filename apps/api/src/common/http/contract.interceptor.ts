/**
 * Global interceptor behind `@Endpoint` (see `endpoint.decorator.ts`): request validation against
 * the route's Valibot schemas and the success envelope. Handlers without `@Endpoint` (health) get
 * a plain `{ data }` envelope.
 */
import {
	Injectable,
	StreamableFile,
	type CallHandler,
	type ExecutionContext,
	type NestInterceptor
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import {
	HEADER_ETAG,
	validationErrorBody,
	versionEtag,
	type RouteSpec
} from '@karketplace/contracts';
import type { Request, Response } from 'express';
import { map, type Observable } from 'rxjs';
import * as v from 'valibot';
import { AppError } from '../errors/app-error.js';
import type { Page } from '../persistence/pagination.js';
import { getRouteSpec } from './endpoint.decorator.js';
import { isWithStatus } from './with-status.js';

export const VALIDATED = Symbol('karketplace:validated');

export interface ValidatedInput {
	body?: unknown;
	query?: unknown;
}

declare module 'express' {
	interface Request {
		[VALIDATED]?: ValidatedInput;
	}
}

@Injectable()
export class ContractInterceptor implements NestInterceptor {
	constructor(private readonly reflector: Reflector) {}

	intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
		if (context.getType() !== 'http') return next.handle();
		const http = context.switchToHttp();
		const req = http.getRequest<Request>();
		const res = http.getResponse<Response>();
		const route = getRouteSpec(this.reflector, context);
		if (route) req[VALIDATED] = validate(route, req);
		return next.handle().pipe(map((result: unknown) => toSuccessBody(route, result, res)));
	}
}

function validate(route: RouteSpec, req: Request): ValidatedInput {
	const input: ValidatedInput = {};
	const issues: v.BaseIssue<unknown>[] = [];
	if (route.query) {
		const result = v.safeParse(route.query, { ...(req.query as object) });
		if (result.success) input.query = result.output;
		else issues.push(...result.issues);
	}
	if (route.body) {
		const result = v.safeParse(route.body, req.body ?? {});
		if (result.success) input.body = result.output;
		else issues.push(...result.issues);
	}
	if (issues.length > 0) {
		const body = validationErrorBody(route, issues);
		throw new AppError('VALIDATION', body.message, { fieldErrors: body.fieldErrors });
	}
	return input;
}

/**
 * The body sent for a handler's result: applies `withStatus`, wraps the result in the route's
 * success envelope (`{ data }` when there is no route) and sets `ETag` on `etag` routes.
 */
function toSuccessBody(route: RouteSpec | undefined, result: unknown, res: Response): unknown {
	if (isWithStatus(result)) {
		overrideStatus(res, result.status);
		result = result.value;
	}
	if (result instanceof StreamableFile) return result;
	switch (route?.response ?? 'data') {
		case 'none':
			return undefined;
		case 'binary':
			return result;
		case 'page': {
			const page = result as Page<unknown>;
			return { data: page.items, page: { nextCursor: page.nextCursor } };
		}
		default:
			if (route?.etag) setEtag(res, result);
			return { data: result ?? null };
	}
}

function setEtag(res: Response, result: unknown): void {
	const version = (result as { version?: unknown } | null)?.version;
	if (typeof version === 'number') res.setHeader(HEADER_ETAG, versionEtag(version));
}

/**
 * Nest applies the `@HttpCode` status before the handler and again when it replies; swap that
 * code for `status` on this response (other codes, e.g. an error status, pass through).
 */
function overrideStatus(res: Response, status: number): void {
	const defaultStatus = res.statusCode;
	const original = res.status.bind(res);
	res.status = ((code: number) =>
		original(code === defaultStatus ? status : code)) as Response['status'];
	original(status);
}
