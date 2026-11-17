/**
 * Wire conventions shared by every route (SDD 5.4.1 as amended by the backend-conventions ticket).
 */
import { isServerErrorCode, type ServerErrorCode } from './errors.ts';

/** Every REST route lives under this prefix; feature paths are relative to it. */
export const API_PREFIX = '/api/v1';
/** WebSocket endpoint, same origin as the app. Server-to-client events only (see `events.ts`). */
export const WS_PATH = '/ws';
/** HttpOnly, SameSite=Lax cookie holding the JWE access token. */
export const SESSION_COOKIE = 'access_token';

export const HEADER_IF_MATCH = 'If-Match';
export const HEADER_ETAG = 'ETag';
export const HEADER_RETRY_AFTER = 'Retry-After';
/** Echoed on every response; also copied into `ErrorEnvelope.error.requestId`. */
export const HEADER_REQUEST_ID = 'X-Request-Id';

/* ---------- envelopes ---------- */

/** Success body for one item. */
export interface DataEnvelope<T> {
	data: T;
}

export interface PageInfo {
	/** Opaque. `null` when there is nothing after this page. */
	nextCursor: string | null;
}

/** Success body for a list. */
export interface PageEnvelope<T> {
	data: T[];
	page: PageInfo;
}

export interface ErrorBody {
	code: ServerErrorCode;
	/** Safe, user-facing message. */
	message: string;
	/** First issue per input field, keyed like the gateway input (see `toFieldErrors`). */
	fieldErrors?: Record<string, string>;
	/** Seconds until a retry is allowed; set with `RATE_LIMITED`. */
	retryAfter?: number;
	requestId?: string;
}

/** Failure body for every non-2xx answer the API produces itself. */
export interface ErrorEnvelope {
	error: ErrorBody;
}

export function isErrorEnvelope(value: unknown): value is ErrorEnvelope {
	if (typeof value !== 'object' || value === null || !('error' in value)) return false;
	const error = (value as { error: unknown }).error;
	return (
		typeof error === 'object' &&
		error !== null &&
		isServerErrorCode((error as { code?: unknown }).code) &&
		typeof (error as { message?: unknown }).message === 'string' &&
		(!('fieldErrors' in error) || isFieldErrors(error.fieldErrors)) &&
		(!('retryAfter' in error) ||
			(typeof error.retryAfter === 'number' &&
				Number.isFinite(error.retryAfter) &&
				error.retryAfter >= 0))
	);
}

function isFieldErrors(value: unknown): value is Record<string, string> {
	return (
		typeof value === 'object' &&
		value !== null &&
		!Array.isArray(value) &&
		Object.values(value).every((entry) => typeof entry === 'string')
	);
}

/* ---------- optimistic concurrency ---------- */

/**
 * `ETag` value for a Listing or Transaction version: a strong tag holding the version number,
 * e.g. `"3"`. The body's `version` field carries the same number.
 */
export function versionEtag(version: number): string {
	if (!Number.isSafeInteger(version) || version < 0) throw new RangeError('Invalid version');
	return `"${version}"`;
}

/**
 * Read the version a client sent in `If-Match`. Accepts `"3"`, `W/"3"` and a bare `3`. Returns
 * `null` when the header is missing or not a version tag.
 */
export function parseVersionEtag(header: string | null | undefined): number | null {
	if (!header) return null;
	const match = /^(?:(?:W\/)?"(\d+)"|(\d+))$/.exec(header.trim());
	if (!match) return null;
	const version = Number(match[1] ?? match[2]);
	return Number.isSafeInteger(version) ? version : null;
}
