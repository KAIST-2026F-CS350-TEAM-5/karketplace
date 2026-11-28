/**
 * Every failure leaves the API as the contract's error envelope:
 * `{ error: { code, message, fieldErrors?, retryAfter?, requestId } }` with the status from
 * `HTTP_STATUS_BY_ERROR_CODE`.
 *
 * - `AppError`: as thrown.
 * - Nest `HttpException` (unknown route, payload too large, ...), body-parser errors, and the
 *   Prisma errors a race can produce (unique violation → CONFLICT, missing row → NOT_FOUND,
 *   serialization failure → CONFLICT) are mapped to a code with a generic message.
 * - Anything else: UNKNOWN (500), generic message; the error is logged with the request id.
 */
import {
	Catch,
	HttpException,
	Logger,
	type ArgumentsHost,
	type ExceptionFilter
} from '@nestjs/common';
import {
	HEADER_RETRY_AFTER,
	HTTP_STATUS_BY_ERROR_CODE,
	errorCodeForStatus,
	isServerErrorCode,
	type ErrorEnvelope,
	type ServerErrorCode
} from '@karketplace/contracts';
import type { Request, Response } from 'express';
import { AppError } from '../errors/app-error.js';
import { pathWithoutQuery } from './request-context.js';

const GENERIC: Record<ServerErrorCode, string> = {
	VALIDATION: 'The request is not valid.',
	INVALID_CODE: 'That code is not correct.',
	EXPIRED_CODE: 'This code has expired.',
	UNAUTHENTICATED: 'Sign in to continue.',
	INVALID_CREDENTIALS: 'Email or password is incorrect.',
	FORBIDDEN: 'You are not allowed to do this.',
	RESTRICTED: 'Your account is restricted from this action.',
	UNVERIFIED: 'Verify your email before signing in.',
	NOT_FOUND: 'This page or item does not exist.',
	CONFLICT: 'This changed in the meantime. Reload and try again.',
	DUPLICATE_EMAIL: 'An account with this email already exists.',
	RATE_LIMITED: 'Too many attempts. Try again later.',
	STORAGE_FULL: 'The file could not be stored. Try again later.',
	UNKNOWN: 'Something went wrong. Try again.'
};

@Catch()
export class AppExceptionFilter implements ExceptionFilter {
	private readonly logger = new Logger('Exceptions');

	catch(exception: unknown, host: ArgumentsHost): void {
		if (host.getType() !== 'http') throw exception;
		const http = host.switchToHttp();
		const req = http.getRequest<Request>();
		const res = http.getResponse<Response>();
		const error = this.toAppError(exception, req);
		if (res.headersSent) return;
		const body: ErrorEnvelope = {
			error: {
				code: error.code,
				message: error.message,
				...(error.fieldErrors ? { fieldErrors: error.fieldErrors } : {}),
				...(error.retryAfter !== undefined ? { retryAfter: error.retryAfter } : {}),
				...(req.requestId ? { requestId: req.requestId } : {})
			}
		};
		if (error.retryAfter !== undefined) res.setHeader(HEADER_RETRY_AFTER, String(error.retryAfter));
		res.status(HTTP_STATUS_BY_ERROR_CODE[error.code]).json(body);
	}

	private toAppError(exception: unknown, req: Request): AppError {
		if (exception instanceof AppError) {
			if (exception.cause !== undefined) this.logCause(exception, req);
			return exception;
		}
		if (exception instanceof HttpException) {
			// The Express adapter wraps body-parser failures; the parser's error is the cause.
			const wrappedParserError = bodyParserError(exception.cause);
			if (wrappedParserError) return wrappedParserError;
			const status = exception.getStatus();
			const code = errorCodeForStatus(status);
			if (status >= 500) this.logUnknown(exception, req);
			const serverCode: ServerErrorCode = isServerErrorCode(code) ? code : 'UNKNOWN';
			return new AppError(
				serverCode,
				status === 413 ? 'The request is too large.' : GENERIC[serverCode]
			);
		}
		const parserError = bodyParserError(exception);
		if (parserError) return parserError;
		const prismaError = prismaKnownError(exception);
		if (prismaError) return prismaError;
		this.logUnknown(exception, req);
		return new AppError('UNKNOWN', GENERIC.UNKNOWN);
	}

	private logUnknown(exception: unknown, req: Request): void {
		const where = `${req.method} ${pathWithoutQuery(req)} id=${req.requestId}`;
		this.logger.error(
			`Unhandled error on ${where}`,
			exception instanceof Error ? exception.stack : String(exception)
		);
	}

	private logCause(error: AppError, req: Request): void {
		const cause = error.cause;
		this.logger.warn(
			`${error.code} on ${req.method} ${pathWithoutQuery(req)} id=${req.requestId}: ${cause instanceof Error ? cause.message : String(cause)}`
		);
	}
}

function bodyParserError(exception: unknown): AppError | null {
	const type = (exception as { type?: unknown } | null)?.type;
	if (type === 'entity.parse.failed')
		return new AppError('VALIDATION', 'The request body is not valid JSON.');
	if (type === 'entity.too.large') return new AppError('VALIDATION', 'The request is too large.');
	if (
		(typeof type === 'string' && type.startsWith('entity.')) ||
		type === 'charset.unsupported' ||
		type === 'encoding.unsupported'
	) {
		return new AppError('VALIDATION', GENERIC.VALIDATION);
	}
	return null;
}

function prismaKnownError(exception: unknown): AppError | null {
	if (!(exception instanceof Error) || exception.name !== 'PrismaClientKnownRequestError')
		return null;
	switch ((exception as Error & { code?: string }).code) {
		case 'P2002': // unique constraint (e.g. a second AGREED transaction on one listing)
		case 'P2034': // write conflict / serialization failure
			return new AppError('CONFLICT', GENERIC.CONFLICT);
		case 'P2025': // record required by the operation not found
			return new AppError('NOT_FOUND', GENERIC.NOT_FOUND);
		default:
			return null;
	}
}
