import { Logger } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppError } from '../../src/common/errors/app-error.js';
import { SessionTokens } from '../../src/modules/auth/session-token.js';
import { SessionService } from '../../src/modules/auth/session.service.js';
import { AccountsService } from '../../src/modules/users/accounts.service.js';
import type { UserRecord } from '../../src/modules/users/user.repository.js';
import { startAccounts, type Accounts } from './support/accounts.js';

const IP = '203.0.113.7';
const email = 'kim@kaist.ac.kr';
const password = 'right password';

let accounts: Accounts;
let sessions: SessionService;
let kim: UserRecord;

beforeEach(async () => {
	accounts = await startAccounts();
	sessions = accounts.get(SessionService);
	kim = accounts.users.add({ email, displayName: 'Kim Student' }, password);
});

afterEach(async () => {
	await accounts.close();
});

async function failure(promise: Promise<unknown>): Promise<AppError> {
	try {
		await promise;
	} catch (error) {
		return error as AppError;
	}
	throw new Error('expected the call to fail');
}

const answer = (error: AppError) => ({
	code: error.code,
	message: error.message,
	fieldErrors: error.fieldErrors
});

describe('FR-AUTH-08: a verified student signs in with the right password', () => {
	it('answers the current account and a session token, and records the sign-in', async () => {
		const { user, token } = await sessions.login(email, password, IP);

		expect(user).toEqual({
			id: kim.id,
			displayName: 'Kim Student',
			email,
			role: 'STUDENT',
			verifiedAt: kim.verifiedAt?.toISOString(),
			joinedAt: kim.createdAt.toISOString(),
			restrictions: []
		});
		const session = await sessions.authenticate(token);
		expect(session?.principal).toEqual({
			id: kim.id,
			role: 'STUDENT',
			displayName: 'Kim Student',
			isAdmin: false
		});
		expect(accounts.database.audit).toContainEqual(
			expect.objectContaining({
				action: 'auth.login',
				actorId: kim.id,
				targetType: 'Session',
				targetId: session?.jti
			})
		);
	});

	it('gives the same answer for a wrong password and for an unknown email', async () => {
		const wrongPassword = await failure(sessions.login(email, 'wrong password', IP));
		const unknownEmail = await failure(sessions.login('lee@kaist.ac.kr', password, IP));

		expect(answer(wrongPassword)).toEqual({
			code: 'INVALID_CREDENTIALS',
			message: 'Email or password is incorrect.',
			fieldErrors: undefined
		});
		expect(answer(unknownEmail)).toEqual(answer(wrongPassword));
		// The unknown email still costs a password comparison, so timing does not tell either.
		expect(accounts.hasher.dummyChecks).toBe(1);
	});

	it('lets a restricted account sign in and shows the restrictions in force', async () => {
		const restriction = accounts.restrictions.add(kim.id, { scope: 'COMMUNICATE' });
		accounts.restrictions.add(kim.id, { scope: 'ALL', revokedAt: new Date() });

		const { user } = await sessions.login(email, password, IP);

		expect(user.restrictions).toEqual([
			{
				id: restriction.id,
				userId: kim.id,
				scope: 'COMMUNICATE',
				reason: restriction.reason,
				startsAt: restriction.startsAt.toISOString(),
				endsAt: null,
				createdBy: restriction.createdById,
				revokedAt: null,
				reportId: null
			}
		]);
	});
});

describe('BR-02: only verified addresses sign in', () => {
	it('answers UNVERIFIED for the right password of a pending account', async () => {
		accounts.users.add(
			{ email: 'new@kaist.ac.kr', status: 'PENDING', verifiedAt: null },
			'new password'
		);

		expect(answer(await failure(sessions.login('new@kaist.ac.kr', 'new password', IP)))).toEqual({
			code: 'UNVERIFIED',
			message: 'Verify your email before signing in.',
			fieldErrors: undefined
		});
		expect((await failure(sessions.login('new@kaist.ac.kr', 'guess', IP))).code).toBe(
			'INVALID_CREDENTIALS'
		);
	});

	it('does not accept a token of an account that is not active and verified', async () => {
		const pending = accounts.users.add({
			email: 'p@kaist.ac.kr',
			status: 'PENDING',
			verifiedAt: null
		});
		const { token } = await accounts.get(SessionTokens).issue(pending.id, pending.tokenVersion);

		expect(await sessions.authenticate(token)).toBeNull();
	});
});

describe('FR-AUTH-07: only a valid, unrevoked session token authenticates', () => {
	it('refuses a missing or unreadable token and one of an unknown account', async () => {
		const { token } = await accounts
			.get(SessionTokens)
			.issue('00000000-0000-4000-8000-000000000000', 1);

		expect(await sessions.authenticate(null)).toBeNull();
		expect(await sessions.authenticate('not-a-token')).toBeNull();
		expect(await sessions.authenticate(token)).toBeNull();
	});

	it('refuses the token after sign-out, and only that one', async () => {
		const first = await sessions.login(email, password, IP);
		const second = await sessions.login(email, password, IP);
		const session = await sessions.authenticate(first.token);

		await sessions.logout(session!);

		expect(await sessions.authenticate(first.token)).toBeNull();
		expect(await sessions.authenticate(second.token)).not.toBeNull();
		expect(accounts.database.audit).toContainEqual(
			expect.objectContaining({ action: 'auth.logout', actorId: kim.id, targetId: session?.jti })
		);
		expect(accounts.events).toContainEqual(
			expect.objectContaining({
				name: 'session.revoked',
				payload: { userId: kim.id, jti: session?.jti }
			})
		);
	});

	it('refuses every earlier token once the password is replaced', async () => {
		const { token } = await sessions.login(email, password, IP);

		await accounts.get(AccountsService).replacePassword(kim.id, 'plain:new password');

		expect(await sessions.authenticate(token)).toBeNull();
		const fresh = await sessions.login(email, 'new password', IP);
		expect(await sessions.authenticate(fresh.token)).not.toBeNull();
	});

	it('reads the role from the account on every request, not from the token', async () => {
		const { token } = await sessions.login(email, password, IP);

		await accounts.get(AccountsService).grantAdmin(email);

		expect((await sessions.authenticate(token))?.principal).toMatchObject({
			role: 'ADMIN',
			isAdmin: true
		});
	});
});

describe('SDD 5.7.1: during a Valkey outage sessions are checked against PostgreSQL', () => {
	it('keeps a valid session working and warns without naming the token', async () => {
		const { token } = await sessions.login(email, password, IP);
		const { jti } = (await sessions.authenticate(token))!;
		const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
		accounts.valkey.down = true;

		expect((await sessions.authenticate(token))?.principal.id).toBe(kim.id);

		expect(warn).toHaveBeenCalledOnce();
		const logged = warn.mock.calls.flat().join(' ');
		expect(logged).toContain('Connection is closed.');
		expect(logged).not.toContain(jti);
		expect(logged).not.toContain(token);
		warn.mockRestore();
	});

	it('keeps a signed-out session refused, from the sign-out entry in the audit log', async () => {
		const signedOut = await sessions.login(email, password, IP);
		const other = await sessions.login(email, password, IP);
		await sessions.logout((await sessions.authenticate(signedOut.token))!);
		const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
		accounts.valkey.down = true;

		expect(await sessions.authenticate(signedOut.token)).toBeNull();
		// Its sign-in entry carries the same token id; only a sign-out entry revokes.
		expect((await sessions.authenticate(other.token))?.principal.id).toBe(kim.id);
		warn.mockRestore();
	});

	it('still ends every session on a password reset', async () => {
		const { token } = await sessions.login(email, password, IP);
		const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
		accounts.valkey.down = true;

		await accounts.get(AccountsService).replacePassword(kim.id, 'plain:new password');

		expect(await sessions.authenticate(token)).toBeNull();
		warn.mockRestore();
	});
});

describe('NFR-SEC-01: repeated sign-in attempts are throttled', () => {
	it('refuses the 11th attempt for one address within 15 minutes, even with the right password', async () => {
		for (let i = 0; i < 10; i++) await failure(sessions.login(email, 'guess', `198.51.100.${i}`));

		const error = await failure(sessions.login(email, password, '198.51.100.99'));
		expect(error.code).toBe('RATE_LIMITED');
		expect(error.message).toBe('Too many attempts. Try again in 15 minutes.');
		expect(error.retryAfter).toBe(900);

		accounts.valkey.advance(900_000);
		expect((await sessions.login(email, password, '198.51.100.99')).user.id).toBe(kim.id);
	});

	it('clears the address count when a sign-in succeeds', async () => {
		for (let i = 0; i < 9; i++) await failure(sessions.login(email, 'guess', IP));
		await sessions.login(email, password, IP);

		for (let i = 0; i < 9; i++) await failure(sessions.login(email, 'guess', IP));
		expect((await sessions.login(email, password, IP)).user.id).toBe(kim.id);
	});
});
