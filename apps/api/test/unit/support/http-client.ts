/**
 * Calling an API that `startTestApp` (`http-app.ts`) started, as the web client does: a session
 * cookie for an account, `fetch` on a REST path, and the error envelope to expect back.
 */
import { SESSION_COOKIE } from '@karketplace/contracts';
import { expect } from 'vitest';
import { JoseSessionTokens } from '../../../src/modules/auth/session-token.js';
import type { UserRecord } from '../../../src/modules/users/user.repository.js';
import { testConfig, type TestApp } from './http-app.js';

const tokens = new JoseSessionTokens(testConfig());

/** The session cookie of `user`, signed with the test configuration's key. */
export async function cookieFor(user: UserRecord): Promise<string> {
	const { token } = await tokens.issue(user.id, user.tokenVersion);
	return `${SESSION_COOKIE}=${token}`;
}

export interface CallInit {
	method?: string;
	cookie?: string;
	body?: BodyInit;
	/** Sent as the JSON body. */
	json?: unknown;
}

export interface Reply {
	status: number;
	headers: Headers;
	/** A JSON body parsed; any other as its bytes. */
	body: Record<string, unknown> | Buffer;
}

/**
 * `call(path, init)` sends a request to `/api/v1<path>` of the app `api()` returns, which is read
 * on each call, so the app may start after `call` is made.
 */
export function caller(api: () => TestApp): (path: string, init?: CallInit) => Promise<Reply> {
	return async (path, init = {}) => {
		const headers: Record<string, string> = {};
		if (init.cookie) headers.cookie = init.cookie;
		if (init.json !== undefined) headers['content-type'] = 'application/json';
		const response = await fetch(`${api().origin}/api/v1${path}`, {
			method: init.method ?? 'GET',
			headers,
			body: init.json !== undefined ? JSON.stringify(init.json) : init.body
		});
		const type = response.headers.get('content-type') ?? '';
		const body = type.includes('json')
			? ((await response.json()) as Record<string, unknown>)
			: Buffer.from(await response.arrayBuffer());
		return { status: response.status, headers: response.headers, body };
	};
}

/** The error envelope with `code`, `message` and `extra`, whatever its request id. */
export const error = (code: string, message: string, extra: Record<string, unknown> = {}) => ({
	error: { code, message, ...extra, requestId: expect.any(String) }
});
