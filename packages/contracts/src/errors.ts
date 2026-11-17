/**
 * Error codes, the client-side `Result`, and how codes map onto HTTP statuses.
 *
 * The API answers every failure with an `ErrorEnvelope` whose `code` is a `ServerErrorCode`. The
 * web gateway turns the envelope into a `GatewayError`; transport failures become `NETWORK`.
 */

export const GATEWAY_ERROR_CODES = [
	'VALIDATION',
	'UNAUTHENTICATED',
	'FORBIDDEN',
	'RESTRICTED',
	'NOT_FOUND',
	'CONFLICT',
	'DUPLICATE_EMAIL',
	'INVALID_CODE',
	'EXPIRED_CODE',
	'RATE_LIMITED',
	'UNVERIFIED',
	'INVALID_CREDENTIALS',
	'STORAGE_FULL',
	'NETWORK',
	'UNKNOWN'
] as const;
export type GatewayErrorCode = (typeof GATEWAY_ERROR_CODES)[number];

/** Codes the API may put on the wire. `NETWORK` is produced only by the client. */
export type ServerErrorCode = Exclude<GatewayErrorCode, 'NETWORK'>;

export interface GatewayError {
	code: GatewayErrorCode;
	/** Safe, user-facing explanation of why the action could not be completed. */
	message: string;
	/** Field-level issues keyed by input name. */
	fieldErrors?: Record<string, string>;
	/** Seconds until a retry is allowed (rate limits). */
	retryAfter?: number;
}

export type Result<T> = { ok: true; data: T } | { ok: false; error: GatewayError };

/**
 * One HTTP status per code. The client decides on `code`, never on the status; the status exists
 * for proxies, logs and browser tooling.
 *
 * - `VALIDATION` 400: schema failure, or a business-rule failure reported against a field.
 * - `INVALID_CODE` / `EXPIRED_CODE` 400: a wrong or spent verification / reset code.
 * - `UNAUTHENTICATED` 401: no cookie, an expired or revoked token, or an account that is gone.
 * - `INVALID_CREDENTIALS` 401: login failed (same answer for unknown email and wrong password).
 * - `FORBIDDEN` 403: signed in but not allowed (not the owner, not an admin, own content, ...).
 * - `RESTRICTED` 403: an active Restriction blocks the action; `message` names scope and end.
 * - `UNVERIFIED` 403: login to an account whose email is not verified yet.
 * - `NOT_FOUND` 404: missing, or hidden from this user (removed content, not a participant).
 * - `CONFLICT` / `DUPLICATE_EMAIL` 409: the state changed or does not allow the command, a stale
 *   `If-Match` version, or an email that is already registered.
 * - `RATE_LIMITED` 429: also sets the `Retry-After` header and `retryAfter` in the body.
 * - `STORAGE_FULL` 507: object storage refused the upload.
 * - `UNKNOWN` 500: anything unexpected; the body carries only a generic message and `requestId`.
 */
export const HTTP_STATUS_BY_ERROR_CODE = {
	VALIDATION: 400,
	INVALID_CODE: 400,
	EXPIRED_CODE: 400,
	UNAUTHENTICATED: 401,
	INVALID_CREDENTIALS: 401,
	FORBIDDEN: 403,
	RESTRICTED: 403,
	UNVERIFIED: 403,
	NOT_FOUND: 404,
	CONFLICT: 409,
	DUPLICATE_EMAIL: 409,
	RATE_LIMITED: 429,
	STORAGE_FULL: 507,
	UNKNOWN: 500
} as const satisfies Record<ServerErrorCode, number>;

export function isServerErrorCode(value: unknown): value is ServerErrorCode {
	return typeof value === 'string' && Object.hasOwn(HTTP_STATUS_BY_ERROR_CODE, value);
}

/**
 * Fallback for a failed response without a readable `ErrorEnvelope` (a proxy error page, an empty
 * body). Prefer the envelope's `code` whenever there is one.
 */
export function errorCodeForStatus(status: number): GatewayErrorCode {
	if (status === 400 || status === 413 || status === 415 || status === 422) return 'VALIDATION';
	if (status === 401) return 'UNAUTHENTICATED';
	if (status === 403) return 'FORBIDDEN';
	if (status === 404 || status === 410) return 'NOT_FOUND';
	if (status === 409 || status === 412 || status === 428) return 'CONFLICT';
	if (status === 429) return 'RATE_LIMITED';
	if (status === 502 || status === 503 || status === 504) return 'NETWORK';
	if (status === 507) return 'STORAGE_FULL';
	return 'UNKNOWN';
}
