import {
	API_PREFIX,
	errorCodeForStatus,
	isErrorEnvelope,
	versionEtag,
	type GatewayError,
	type PageEnvelope,
	type Result
} from '@karketplace/contracts';

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
export type QueryParameters = Readonly<
	Record<string, string | number | boolean | null | undefined>
>;
export type RequestOptions = {
	path: `/${string}`;
	method?: HttpMethod;
	query?: QueryParameters;
	body?: unknown;
	version?: number;
	signal?: AbortSignal;
};

const MESSAGES = {
	VALIDATION: 'Check what you entered and try again.',
	UNAUTHENTICATED: 'Sign in to continue.',
	FORBIDDEN: 'You do not have permission to do that.',
	NOT_FOUND: 'This item does not exist or is no longer available.',
	CONFLICT: 'This changed since you opened it. Reload and try again.',
	RATE_LIMITED: 'Too many attempts. Wait a moment and try again.',
	STORAGE_FULL: 'Photo storage is full. Try again later.',
	NETWORK: 'Karketplace cannot be reached. Check your connection and try again.',
	UNKNOWN: 'Something went wrong. Try again.'
};

export const failure = (code: GatewayError['code'], message?: string): Result<never> => ({
	ok: false,
	error: { code, message: message ?? MESSAGES[code as keyof typeof MESSAGES] ?? MESSAGES.UNKNOWN }
});

/** JSON responses and multipart uploads. It never retries or aggregates pages. */
export class Transport {
	#fetch: typeof fetch;
	#prefix: () => string;
	#readTimeout: number;

	constructor(
		options: { fetch?: typeof fetch; prefix?: string | (() => string); readTimeoutMs?: number } = {}
	) {
		this.#fetch = options.fetch ?? ((...args) => fetch(...args));
		const prefix = options.prefix ?? API_PREFIX;
		this.#prefix = typeof prefix === 'function' ? prefix : () => prefix;
		this.#readTimeout = options.readTimeoutMs ?? 15_000;
	}

	async request<T>(options: RequestOptions): Promise<Result<T>> {
		const response = await this.#send(options);
		if (!response.ok) return response;
		const json = response.data;
		if (!json || typeof json !== 'object' || !Object.hasOwn(json, 'data'))
			return failure('UNKNOWN');
		return { ok: true, data: (json as { data: T }).data };
	}

	async page<T>(options: RequestOptions): Promise<Result<PageEnvelope<T>>> {
		const response = await this.#send(options);
		if (!response.ok) return response;
		const json = response.data as Partial<PageEnvelope<T>> | null;
		if (
			!json ||
			!Array.isArray(json.data) ||
			!json.page ||
			!(json.page.nextCursor === null || typeof json.page.nextCursor === 'string')
		)
			return failure('UNKNOWN');
		return { ok: true, data: { data: json.data, page: { nextCursor: json.page.nextCursor } } };
	}

	async empty(options: RequestOptions): Promise<Result<null>> {
		const response = await this.#send(options);
		return response.ok ? { ok: true, data: null } : response;
	}

	async #send(options: RequestOptions): Promise<Result<unknown>> {
		const method = options.method ?? 'GET';
		const headers: Record<string, string> = { Accept: 'application/json' };
		let body: BodyInit | undefined;
		let url: string;
		try {
			const prefix = this.#prefix();
			if (
				!prefix.startsWith('/') ||
				prefix.startsWith('//') ||
				/[?#\\]/.test(prefix) ||
				/[?#\\]/.test(options.path)
			)
				return failure('VALIDATION');
			const query = new URLSearchParams();
			for (const [key, value] of Object.entries(options.query ?? {})) {
				if (value !== null && value !== undefined) query.set(key, String(value));
			}
			url = prefix.replace(/\/$/, '') + options.path + (query.size ? `?${query}` : '');
			if (options.body instanceof FormData) {
				body = options.body;
			} else if (options.body !== undefined) {
				headers['Content-Type'] = 'application/json';
				body = JSON.stringify(options.body);
			}
			if (options.version !== undefined) headers['If-Match'] = versionEtag(options.version);
		} catch {
			return failure('VALIDATION');
		}
		const signals = [
			options.signal,
			method === 'GET' ? AbortSignal.timeout(this.#readTimeout) : undefined
		].filter((signal): signal is AbortSignal => signal !== undefined);
		let response: Response;
		try {
			response = await this.#fetch(url, {
				method,
				headers,
				body,
				credentials: 'same-origin',
				cache: 'no-store',
				signal: signals.length ? AbortSignal.any(signals) : undefined
			});
		} catch {
			return failure('NETWORK');
		}
		if (!response.ok) {
			try {
				const json: unknown = await response.json();
				if (isErrorEnvelope(json)) {
					const { code, message, fieldErrors, retryAfter } = json.error;
					return {
						ok: false,
						error: {
							code,
							message,
							...(fieldErrors && { fieldErrors }),
							...(retryAfter !== undefined && { retryAfter })
						}
					};
				}
			} catch {
				/* Proxy HTML and empty responses use a safe status-based explanation. */
			}
			const code = errorCodeForStatus(response.status);
			const result = failure(code);
			const retryAfter = Number(response.headers.get('Retry-After'));
			if (!result.ok && code === 'RATE_LIMITED' && Number.isFinite(retryAfter) && retryAfter > 0)
				result.error.retryAfter = retryAfter;
			return result;
		}
		if (response.status === 204) return { ok: true, data: null };
		try {
			return { ok: true, data: await response.json() };
		} catch {
			return failure('UNKNOWN');
		}
	}
}
