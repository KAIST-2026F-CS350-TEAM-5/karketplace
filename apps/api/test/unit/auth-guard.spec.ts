import { Controller, Get, Logger, Post } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { routes, SESSION_COOKIE } from '@karketplace/contracts';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { AuditLogService } from '../../src/common/audit/audit-log.service.js';
import {
	AdminOnly,
	CurrentUser,
	Public,
	type Principal
} from '../../src/common/auth/auth.decorators.js';
import { Endpoint } from '../../src/common/http/endpoint.decorator.js';
import { ValkeyTokenBlacklist } from '../../src/infrastructure/valkey/valkey-stores.js';
import { AuthGuard } from '../../src/modules/auth/auth.guard.js';
import { JoseSessionTokens } from '../../src/modules/auth/session-token.js';
import { MeController } from '../../src/modules/users/me.controller.js';
import { RestrictionPolicy } from '../../src/modules/users/restriction-policy.service.js';
import type { UserRecord } from '../../src/modules/users/user.repository.js';
import { accountFakes, accountProviders } from './support/accounts.js';
import { startTestApp, testConfig, type TestApp } from './support/http-app.js';

@Controller('probe')
class ProbeController {
	constructor(private readonly restrictions: RestrictionPolicy) {}

	@Public()
	@Get('open')
	open() {
		return 'open';
	}

	@Get('private')
	whoAmI(@CurrentUser() me: Principal) {
		return me;
	}

	@AdminOnly()
	@Get('admin')
	admin(@CurrentUser() me: Principal) {
		return me.id;
	}

	@Post('listings')
	async post(@CurrentUser() me: Principal) {
		await this.restrictions.assertAllowed(me.id, 'POST_CONTENT');
		return 'posted';
	}
}

/** `@Public()` on a contract route whose rule is `user`. */
@Controller('lowered')
class LoweredController {
	@Public()
	@Endpoint(routes.getMe)
	me() {
		return null;
	}
}

const fakes = accountFakes();
const tokens = new JoseSessionTokens(testConfig());
let api: TestApp;
let student: UserRecord;
let admin: UserRecord;
let restricted: UserRecord;

beforeAll(async () => {
	api = await startTestApp({
		controllers: [MeController, ProbeController, LoweredController],
		providers: [
			...accountProviders(fakes),
			// No database behind this app; none of these sessions was signed out.
			{ provide: AuditLogService, useValue: { hasEntry: async () => false } },
			{ provide: APP_GUARD, useClass: AuthGuard }
		]
	});
	student = fakes.users.add({ email: 'kim@kaist.ac.kr', displayName: 'Kim Student' });
	admin = fakes.users.add({ email: 'admin@kaist.ac.kr', role: 'ADMIN' });
	restricted = fakes.users.add({ email: 'lee@kaist.ac.kr' });
	fakes.restrictions.add(restricted.id, { scope: 'POST_CONTENT', reason: 'Spam' });
});

afterAll(async () => {
	await api.close();
});

async function cookieFor(user: UserRecord): Promise<string> {
	const { token } = await tokens.issue(user.id, user.tokenVersion);
	return `${SESSION_COOKIE}=${token}`;
}

async function call(path: string, cookie?: string, method = 'GET') {
	const response = await fetch(`${api.origin}/api/v1${path}`, {
		method,
		headers: cookie ? { cookie } : {}
	});
	return { status: response.status, body: (await response.json()) as Record<string, unknown> };
}

const unauthenticated = {
	status: 401,
	body: {
		error: {
			code: 'UNAUTHENTICATED',
			message: 'Sign in to continue.',
			requestId: expect.any(String)
		}
	}
};

describe('FR-AUTH-11: routes marked public answer without a session', () => {
	it('lets a @Public() handler answer without a cookie', async () => {
		expect(await call('/probe/open')).toEqual({ status: 200, body: { data: 'open' } });
	});

	it('does not let @Public() lower the rule of a contract route', async () => {
		expect(await call('/lowered/me')).toEqual(unauthenticated);
	});
});

describe('FR-AUTH-07: protected routes need a valid session cookie', () => {
	it('answers the contract’s UNAUTHENTICATED envelope without a cookie', async () => {
		expect(await call('/me')).toEqual(unauthenticated);
		expect(await call('/probe/private')).toEqual(unauthenticated);
	});

	it('answers UNAUTHENTICATED for a cookie that is not a session', async () => {
		expect(await call('/me', `${SESSION_COOKIE}=forged`)).toEqual(unauthenticated);
		expect(await call('/me', `${SESSION_COOKIE}=`)).toEqual(unauthenticated);
		expect(await call('/me', 'other=1')).toEqual(unauthenticated);
	});

	it('answers UNAUTHENTICATED for a revoked session', async () => {
		const { token, claims } = await tokens.issue(student.id, student.tokenVersion);
		await new ValkeyTokenBlacklist(fakes.valkey.client).revoke(claims.jti, claims.exp);

		expect(await call('/me', `${SESSION_COOKIE}=${token}`)).toEqual(unauthenticated);
	});

	it('gives the handler the signed-in account, read among other cookies', async () => {
		const cookie = `theme=dark; ${await cookieFor(student)}; lang=ko`;

		expect(await call('/probe/private', cookie)).toEqual({
			status: 200,
			body: {
				data: { id: student.id, role: 'STUDENT', displayName: 'Kim Student', isAdmin: false }
			}
		});
	});
});

describe('FR-AUTH-08: GET /me restores the session', () => {
	it('answers the current account with the restrictions in force', async () => {
		const { status, body } = await call('/me', await cookieFor(restricted));

		expect(status).toBe(200);
		expect(body.data).toMatchObject({
			id: restricted.id,
			email: 'lee@kaist.ac.kr',
			role: 'STUDENT',
			restrictions: [expect.objectContaining({ scope: 'POST_CONTENT', reason: 'Spam' })]
		});
	});
});

describe('NFR-SEC-03: administrator routes check the role on the server', () => {
	it('refuses a student with FORBIDDEN and lets an administrator in', async () => {
		expect(await call('/probe/admin', await cookieFor(student))).toEqual({
			status: 403,
			body: {
				error: {
					code: 'FORBIDDEN',
					message: 'Only administrators can use moderation tools.',
					requestId: expect.any(String)
				}
			}
		});
		expect(await call('/probe/admin', await cookieFor(admin))).toEqual({
			status: 200,
			body: { data: admin.id }
		});
		expect(await call('/probe/admin')).toEqual(unauthenticated);
	});
});

describe('BR-10: a restricted account keeps its session but not the restricted action', () => {
	it('answers RESTRICTED for the blocked action and still serves the account', async () => {
		const cookie = await cookieFor(restricted);

		expect(await call('/probe/listings', cookie, 'POST')).toEqual({
			status: 403,
			body: {
				error: {
					code: 'RESTRICTED',
					message: 'Your account is restricted from posting listings and requests. Reason: Spam',
					requestId: expect.any(String)
				}
			}
		});
		expect((await call('/me', cookie)).status).toBe(200);
		expect(await call('/probe/listings', await cookieFor(student), 'POST')).toEqual({
			status: 201,
			body: { data: 'posted' }
		});
	});
});

describe('SDD 5.7.1: during a Valkey outage ordinary authorization uses PostgreSQL', () => {
	it('still restores the session with GET /me, restrictions included', async () => {
		const cookie = await cookieFor(restricted);
		const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
		fakes.valkey.down = true;
		try {
			const { status, body } = await call('/me', cookie);

			expect(status).toBe(200);
			expect(body.data).toMatchObject({
				id: restricted.id,
				restrictions: [expect.objectContaining({ scope: 'POST_CONTENT', reason: 'Spam' })]
			});
		} finally {
			fakes.valkey.down = false;
			warn.mockRestore();
		}
	});
});
