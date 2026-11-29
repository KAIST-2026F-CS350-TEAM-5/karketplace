/**
 * The one error type feature code throws. The global exception filter turns it into the contract's
 * error envelope `{ error: { code, message, fieldErrors?, retryAfter?, requestId } }` with the
 * status from `HTTP_STATUS_BY_ERROR_CODE`. Messages are user-facing: copy them from the comment
 * above the route in `packages/contracts/src/routes.ts`.
 *
 *   throw notFound('This listing does not exist.');
 *   throw conflict('This listing is already removed.');
 *   throw validation('Check the highlighted fields.', { images: 'One or more photos ...' });
 *
 * Anything that is not an `AppError` becomes `UNKNOWN` (500) with a generic message; its details
 * go to the server log only.
 */
import { HTTP_STATUS_BY_ERROR_CODE, type ServerErrorCode } from '@karketplace/contracts';

export interface AppErrorOptions {
	fieldErrors?: Record<string, string>;
	/** Seconds; with `RATE_LIMITED` it also sets the `Retry-After` header. */
	retryAfter?: number;
	/** Logged by the filter, never sent to the client. */
	cause?: unknown;
}

export class AppError extends Error {
	readonly code: ServerErrorCode;
	readonly fieldErrors?: Record<string, string>;
	readonly retryAfter?: number;

	constructor(code: ServerErrorCode, message: string, options: AppErrorOptions = {}) {
		super(message, options.cause === undefined ? undefined : { cause: options.cause });
		this.name = 'AppError';
		this.code = code;
		if (options.fieldErrors && Object.keys(options.fieldErrors).length > 0) {
			this.fieldErrors = options.fieldErrors;
		}
		if (options.retryAfter !== undefined)
			this.retryAfter = Math.max(1, Math.ceil(options.retryAfter));
	}

	get status(): number {
		return HTTP_STATUS_BY_ERROR_CODE[this.code];
	}
}

export function isAppError(value: unknown): value is AppError {
	return value instanceof AppError;
}

/* ---------- factories (one per code the feature modules raise) ---------- */

export const validation = (message: string, fieldErrors?: Record<string, string>) =>
	new AppError('VALIDATION', message, { fieldErrors });

export const notFound = (
	message = 'This item does not exist.',
	fieldErrors?: Record<string, string>
) => new AppError('NOT_FOUND', message, { fieldErrors });

export const forbidden = (message = 'You are not allowed to do this.') =>
	new AppError('FORBIDDEN', message);

export const conflict = (message: string) => new AppError('CONFLICT', message);

/** An active restriction blocks the action; build the message with the restriction wording. */
export const restricted = (message: string) => new AppError('RESTRICTED', message);

export const unauthenticated = (message = 'Sign in to continue.') =>
	new AppError('UNAUTHENTICATED', message);

export const rateLimited = (message: string, retryAfterSeconds: number) =>
	new AppError('RATE_LIMITED', message, { retryAfter: retryAfterSeconds });

export const duplicateEmail = (message: string, fieldErrors?: Record<string, string>) =>
	new AppError('DUPLICATE_EMAIL', message, { fieldErrors });

export const invalidCode = (message: string, fieldErrors?: Record<string, string>) =>
	new AppError('INVALID_CODE', message, { fieldErrors });

export const expiredCode = (message: string, fieldErrors?: Record<string, string>) =>
	new AppError('EXPIRED_CODE', message, { fieldErrors });

export const invalidCredentials = (message = 'Email or password is incorrect.') =>
	new AppError('INVALID_CREDENTIALS', message);

export const unverified = (message = 'Verify your email before signing in.') =>
	new AppError('UNVERIFIED', message);

export const storageFull = (
	message = 'The photo could not be stored. Try again later.',
	cause?: unknown
) => new AppError('STORAGE_FULL', message, { cause });
