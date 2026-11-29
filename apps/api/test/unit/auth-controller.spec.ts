import { APP_GUARD } from '@nestjs/core';
import type { CurrentUser } from '@karketplace/contracts';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { SessionInfo } from '../../src/common/auth/auth.decorators.js';
import { rateLimited } from '../../src/common/errors/app-error.js';
import { AuthController } from '../../src/modules/auth/auth.controller.js';
import { AuthGuard } from '../../src/modules/auth/auth.guard.js';
import { PasswordResetService } from '../../src/modules/auth/password-reset.service.js';
import { RegistrationService } from '../../src/modules/auth/registration.service.js';
import { SessionCookie } from '../../src/modules/auth/session-cookie.js';
import { SessionService } from '../../src/modules/auth/session.service.js';
import { APP_ORIGIN, startTestApp, type TestApp } from './support/http-app.js';

const user: CurrentUser = {
	id: '7d1c8c4e-3a0b-4f39-9a51-2f4b0f7f2a10',
	displayName: 'Kim Student',
	email: 'kim@kaist.ac.kr',
	role: 'STUDENT',
	verifiedAt: '2026-11-20T00:00:00.000Z',
	joinedAt: '2026-11-19T00:00:00.000Z',
	restrictions: []
};
const session: SessionInfo = {
	principal: { id: user.id, role: 'STUDENT', displayName: user.displayName, isAdmin: false },
	jti: '0b5c7a1e-8f0e-4c55-9a1d-3f8d2f4b9c11',
	exp: 1_800_000_000
};

/** What reached the services, so a test can tell that a refused request never did. */
const calls: unknown[][] = [];
let loginAnswer: () => Promise<{ user: CurrentUser; token: string }>;

const sessions = {
	authenticate: async (token: string | null) => (token === 'valid-token' ? session : null),
	login: async (email: string, password: string, ip: string) => {
		calls.push(['login', email, password, ip]);
		return loginAnswer();
	},
	logout: async (ended: SessionInfo) => {
		calls.push(['logout', ended.jti]);
	}
};
const registration = {
	register: async (body: unknown, ip: string) => {
		calls.push(['register', body, ip]);
		return { email: 'kim@kaist.ac.kr' };
	},
	verifyEmail: async (email: string, code: string) => {
		calls.push(['verifyEmail', email, code]);
	},
	resend: async (email: string, ip: string) => {
		calls.push(['resend', email, ip]);
		return { retryAfter: 60 };
	}
};
const passwordReset = {
	request: async (email: string, ip: string) => {
		calls.push(['requestPasswordReset', email, ip]);
	},
	reset: async (body: unknown, ip: string) => {
		calls.push(['resetPassword', body, ip]);
	}
};

function startAuthApp(env: Record<string, string> = {}) {
	return startTestApp({
		controllers: [AuthController],
		providers: [
			SessionCookie,
			{ provide: SessionService, useValue: sessions },
			{ provide: RegistrationService, useValue: registration },
			{ provide: PasswordResetService, useValue: passwordReset },
			{ provide: APP_GUARD, useClass: AuthGuard }
		],
		env
	});
}

/**
 * Starts the app for the tests of the enclosing `describe` and closes it after them. One app at a
 * time: nestjs-cls keeps its plugin hooks in a process-wide singleton, so closing one app breaks
 * any other still running in the same file.
 */
function useAuthApp(env: Record<string, string> = {}): () => TestApp {
	let app: TestApp;
	beforeAll(async () => {
		app = await startAuthApp(env);
	});
	afterAll(async () => {
		await app.close();
	});
	return () => app;
}

beforeEach(() => {
	calls.length = 0;
	loginAnswer = async () => ({ user, token: 'issued-token' });
});

function post(app: TestApp, path: string, body?: unknown, headers: Record<string, string> = {}) {
	return fetch(`${app.origin}/api/v1${path}`, {
		method: 'POST',
		headers: {
			origin: APP_ORIGIN,
			...(body === undefined ? {} : { 'content-type': 'application/json' }),
			...headers
		},
		body: body === undefined ? undefined : JSON.stringify(body)
	});
}

const credentials = { email: 'Kim@KAIST.ac.kr ', password: 'right password' };

describe('NFR-SEC-01: the session token travels only in an HttpOnly cookie', () => {
	const api = useAuthApp();

	it('sets a 30-day HttpOnly, SameSite=Lax cookie on sign-in and answers the account', async () => {
		const response = await post(api(), '/auth/login', credentials);

		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({ data: user });
		const cookie = response.headers.get('set-cookie') ?? '';
		expect(cookie).toMatch(
			/^access_token=issued-token; Max-Age=2592000; Path=\/; Expires=[^;]+ GMT; HttpOnly; SameSite=Lax$/
		);
		const expires = Date.parse(cookie.match(/Expires=([^;]+)/)?.[1] ?? '');
		expect(Math.abs(expires - (Date.now() + 2_592_000_000))).toBeLessThan(5_000);
		expect(calls).toEqual([['login', 'kim@kaist.ac.kr', 'right password', expect.any(String)]]);
	});
});

describe('NFR-SEC-01: the cookie follows COOKIE_SECURE and PUBLIC_BASE_PATH', () => {
	const api = useAuthApp({ COOKIE_SECURE: 'true', PUBLIC_BASE_PATH: '/karketplace' });

	it('marks the cookie Secure and scopes it to the public base path', async () => {
		const login = await post(api(), '/auth/login', credentials);
		const logout = await post(api(), '/auth/logout');

		expect(login.headers.get('set-cookie')).toMatch(
			/^access_token=issued-token; Max-Age=2592000; Path=\/karketplace; Expires=[^;]+; HttpOnly; Secure; SameSite=Lax$/
		);
		expect(logout.headers.get('set-cookie')).toBe(
			'access_token=; Path=/karketplace; Expires=Thu, 01 Jan 1970 00:00:00 GMT; HttpOnly; Secure; SameSite=Lax'
		);
	});
});

describe('FR-AUTH-08: sign-out ends the session and clears the cookie', () => {
	const api = useAuthApp();
	const cleared =
		/^access_token=; Path=\/; Expires=Thu, 01 Jan 1970 00:00:00 GMT; HttpOnly; SameSite=Lax$/;

	it('revokes the session of the cookie and clears it', async () => {
		const response = await post(api(), '/auth/logout', undefined, {
			cookie: 'access_token=valid-token'
		});

		expect(response.status).toBe(204);
		expect(await response.text()).toBe('');
		expect(response.headers.get('set-cookie')).toMatch(cleared);
		expect(calls).toEqual([['logout', session.jti]]);
	});

	it('answers 204 and clears the cookie without a session too', async () => {
		const attempts: Record<string, string>[] = [{}, { cookie: 'access_token=expired-token' }];
		for (const headers of attempts) {
			const response = await post(api(), '/auth/logout', undefined, headers);

			expect(response.status).toBe(204);
			expect(response.headers.get('set-cookie')).toMatch(cleared);
		}
		expect(calls).toEqual([]);
	});
});

describe('NFR-SEC-03: a state-changing request from another origin is refused before any handler runs', () => {
	const api = useAuthApp();

	it('refuses a sign-in posted from a foreign page', async () => {
		const response = await post(api(), '/auth/login', credentials, {
			origin: 'https://evil.example'
		});

		expect(response.status).toBe(403);
		expect(await response.json()).toMatchObject({
			error: { code: 'FORBIDDEN', message: 'This request came from another site and was blocked.' }
		});
		expect(response.headers.get('set-cookie')).toBeNull();
		expect(calls).toEqual([]);
	});
});

describe('FR-AUTH-01: the auth routes check their bodies before the services run', () => {
	const api = useAuthApp();

	it('answers VALIDATION for a non-KAIST sign-up and never registers it', async () => {
		const response = await post(api(), '/auth/register', {
			name: 'Kim Student',
			email: 'kim@gmail.com',
			password: 'long enough'
		});

		expect(response.status).toBe(400);
		expect(await response.json()).toMatchObject({
			error: {
				code: 'VALIDATION',
				message: 'Check the highlighted fields.',
				fieldErrors: { email: 'Use your KAIST email address ending in kaist.ac.kr.' }
			}
		});
		expect(calls).toEqual([]);
	});

	it('answers a missing field with that field’s message', async () => {
		const response = await post(api(), '/auth/verify-email', { email: 'kim@kaist.ac.kr' });

		expect(response.status).toBe(400);
		expect(await response.json()).toMatchObject({
			error: {
				code: 'VALIDATION',
				message: 'Enter the 6-digit code.',
				fieldErrors: { code: 'The code has 6 digits.' }
			}
		});
	});

	it('hands each service the normalized body and the client address', async () => {
		const register = await post(api(), '/auth/register', {
			name: ' Kim Student ',
			email: ' KIM@kaist.ac.kr',
			password: 'long enough'
		});
		const verify = await post(api(), '/auth/verify-email', {
			email: 'kim@kaist.ac.kr',
			code: ' 012345 '
		});
		const resend = await post(api(), '/auth/resend-code', { email: 'kim@kaist.ac.kr' });
		const request = await post(api(), '/auth/request-password-reset', { email: 'kim@kaist.ac.kr' });
		const reset = await post(api(), '/auth/reset-password', {
			email: 'kim@kaist.ac.kr',
			code: '654321',
			password: 'new password'
		});

		expect([register.status, verify.status, resend.status, request.status, reset.status]).toEqual([
			201, 204, 200, 204, 204
		]);
		expect(await register.json()).toEqual({ data: { email: 'kim@kaist.ac.kr' } });
		expect(await resend.json()).toEqual({ data: { retryAfter: 60 } });
		const ip = expect.stringMatching(/127\.0\.0\.1$/);
		expect(calls).toEqual([
			['register', { name: 'Kim Student', email: 'kim@kaist.ac.kr', password: 'long enough' }, ip],
			['verifyEmail', 'kim@kaist.ac.kr', '012345'],
			['resend', 'kim@kaist.ac.kr', ip],
			['requestPasswordReset', 'kim@kaist.ac.kr', ip],
			['resetPassword', { email: 'kim@kaist.ac.kr', code: '654321', password: 'new password' }, ip]
		]);
	});
});

describe('NFR-SEC-01: a throttled sign-in says when to try again', () => {
	const api = useAuthApp();

	it('answers 429 with Retry-After and sets no cookie', async () => {
		loginAnswer = () =>
			Promise.reject(rateLimited('Too many attempts. Try again in 15 minutes.', 900));

		const response = await post(api(), '/auth/login', credentials);

		expect(response.status).toBe(429);
		expect(response.headers.get('retry-after')).toBe('900');
		expect(response.headers.get('set-cookie')).toBeNull();
		expect(await response.json()).toMatchObject({
			error: { code: 'RATE_LIMITED', retryAfter: 900 }
		});
	});
});
