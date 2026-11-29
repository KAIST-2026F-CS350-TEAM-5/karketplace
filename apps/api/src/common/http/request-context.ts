/**
 * Request id and access log. `requestIdMiddleware` runs first (installed by `configureApp` in
 * `app.setup.ts`): it takes a sane incoming `X-Request-Id` or makes a UUID, echoes it on the
 * response, and logs one access line when the response finishes: method, path without query
 * string, status, duration, request id. Headers, cookies, bodies and query strings are never
 * logged.
 *
 * Elsewhere, read the id with `currentRequestId()` (CLS; `undefined` outside a request).
 */
import { Logger } from '@nestjs/common';
import { HEADER_REQUEST_ID } from '@karketplace/contracts';
import { ClsServiceManager } from 'nestjs-cls';
import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

declare module 'express' {
	interface Request {
		requestId?: string;
	}
}

const SAFE_ID = /^[A-Za-z0-9._-]{8,64}$/;
const accessLog = new Logger('Http');

export function requestIdMiddleware(req: Request, res: Response, next: NextFunction): void {
	const incoming = req.headers[HEADER_REQUEST_ID.toLowerCase()];
	const id = typeof incoming === 'string' && SAFE_ID.test(incoming) ? incoming : randomUUID();
	req.requestId = id;
	res.setHeader(HEADER_REQUEST_ID, id);
	const started = process.hrtime.bigint();
	res.on('finish', () => {
		const ms = Number(process.hrtime.bigint() - started) / 1e6;
		accessLog.log(
			`${req.method} ${pathWithoutQuery(req)} ${res.statusCode} ${ms.toFixed(1)}ms id=${id}`
		);
	});
	next();
}

/** The request path without its query string: the only form of the URL that is ever logged. */
export function pathWithoutQuery(req: Request): string {
	return (req.originalUrl ?? req.url).split('?')[0];
}

/** The current request's id (also the CLS context id). */
export function currentRequestId(): string | undefined {
	const cls = ClsServiceManager.getClsService();
	return cls.isActive() ? cls.getId() : undefined;
}
