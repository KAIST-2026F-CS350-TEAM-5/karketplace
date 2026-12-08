import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AppError } from '../../src/common/errors/app-error.js';
import { RegistrationService } from '../../src/modules/auth/registration.service.js';
import { SessionService } from '../../src/modules/auth/session.service.js';
import { startAccounts, type Accounts } from './support/accounts.js';

const IP = '203.0.113.7';
const email = 'kim@kaist.ac.kr';
const signUp = { name: 'Kim Student', email, password: 'first password' };

let accounts: Accounts;
let registration: RegistrationService;

beforeEach(async () => {
	accounts = await startAccounts();
	registration = accounts.get(RegistrationService);
});

afterEach(async () => {
	await accounts.close();
});

/** The error a call fails with. */
async function failure(promise: Promise<unknown>): Promise<AppError> {
	try {
		await promise;
	} catch (error) {
		return error as AppError;
	}
	throw new Error('expected the call to fail');
}

function answer(error: AppError) {
	return {
		code: error.code,
		message: error.message,
		fieldErrors: error.fieldErrors,
		retryAfter: error.retryAfter
	};
}

describe('FR-AUTH-01: a KAIST address registers a pending account and gets a code', () => {
	it('creates a PENDING student with the name and a password hash, and emails a code', async () => {
		expect(await registration.register(signUp, IP)).toEqual({ email });

		expect(accounts.users.row(email)).toMatchObject({
			displayName: 'Kim Student',
			role: 'STUDENT',
			status: 'PENDING',
			verifiedAt: null,
			passwordHash: 'plain:first password'
		});
		const [message] = accounts.outbox.to(email);
		expect(message?.subject).toBe('Your Karketplace verification code');
		expect(message?.text).toMatch(/verification code is \d{6}\./);
	});

	it('does not sign the new account in', async () => {
		await registration.register(signUp, IP);

		await expect(
			accounts.get(SessionService).login(email, signUp.password, IP)
		).rejects.toMatchObject({
			code: 'UNVERIFIED',
			message: 'Verify your email before signing in.'
		});
	});
});

describe('Evaluation signup', () => {
	it('requires the evaluation setting before creating an account', async () => {
		await expect(registration.registerEvaluation(signUp, IP)).rejects.toMatchObject({
			code: 'NOT_FOUND'
		});
		expect(accounts.users.count()).toBe(0);
	});

	it('verifies a separate student identity and signs in with the entered address', async () => {
		const evaluation = await startAccounts({ PUBLIC_EVALUATION_SIGNUP: 'true' });
		try {
			const registrations = evaluation.get(RegistrationService);
			const sessions = evaluation.get(SessionService);
			const receipt = await registrations.registerEvaluation(signUp, IP);

			expect(receipt.email).toMatch(/^evaluation-[a-f0-9]{32}@karketplace\.invalid$/);
			expect(receipt.verificationCode).toMatch(/^\d{6}$/);
			expect(evaluation.outbox.sent).toHaveLength(0);
			expect(evaluation.users.row(email)).toBeUndefined();
			expect(evaluation.users.row(receipt.email)).toMatchObject({
				role: 'STUDENT',
				status: 'PENDING'
			});

			await expect(sessions.login(email, signUp.password, IP)).rejects.toMatchObject({
				code: 'UNVERIFIED'
			});
			await expect(
				registrations.registerEvaluation({ ...signUp, password: 'different password' }, IP)
			).rejects.toMatchObject({ code: 'DUPLICATE_EMAIL' });
			await expect(registrations.registerEvaluation(signUp, IP)).rejects.toMatchObject({
				code: 'RATE_LIMITED'
			});
			evaluation.valkey.advance(60_000);
			const retried = await registrations.registerEvaluation(signUp, IP);
			expect(retried.email).toBe(receipt.email);
			expect(evaluation.users.count()).toBe(1);

			await registrations.verifyEmail(retried.email, retried.verificationCode);
			const { user } = await sessions.login(email, signUp.password, IP);
			expect(user).toMatchObject({ email: receipt.email, role: 'STUDENT' });
			expect(evaluation.valkey.keys()).not.toContain(`kp:code:verify:${receipt.email}`);

			const existing = evaluation.users.add(
				{ email, displayName: 'First Owner' },
				'owner password'
			);
			await expect(registrations.registerEvaluation(signUp, IP)).rejects.toMatchObject({
				code: 'DUPLICATE_EMAIL'
			});
			await expect(sessions.login(email, signUp.password, IP)).rejects.toMatchObject({
				code: 'INVALID_CREDENTIALS'
			});
			expect((await sessions.login(email, 'owner password', IP)).user.id).toBe(existing.id);
			expect(evaluation.users.row(email)).toEqual(existing);
		} finally {
			await evaluation.close();
		}
	});
});

describe('BR-01: one account per address', () => {
	it('refuses the address of an active account and changes nothing', async () => {
		const existing = accounts.users.add({ email, displayName: 'First Owner' });

		const error = await failure(registration.register(signUp, IP));

		expect(answer(error)).toEqual({
			code: 'DUPLICATE_EMAIL',
			message: 'An account with this email already exists. Sign in instead.',
			fieldErrors: { email: 'This email is already registered.' },
			retryAfter: undefined
		});
		expect(accounts.users.row(email)).toEqual(existing);
		expect(accounts.users.count()).toBe(1);
		expect(accounts.outbox.sent).toEqual([]);
	});

	it('refuses the address of a pending account too: name, password and code stay', async () => {
		await registration.register(signUp, IP);
		const pending = accounts.users.row(email);
		const code = accounts.outbox.lastCode(email);

		const error = await failure(
			registration.register({ ...signUp, name: 'Someone Else', password: 'other password' }, IP)
		);

		expect(answer(error)).toEqual({
			code: 'DUPLICATE_EMAIL',
			message: 'An account with this email already exists. Sign in instead.',
			fieldErrors: { email: 'This email is already registered.' },
			retryAfter: undefined
		});
		expect(accounts.users.row(email)).toEqual(pending);
		expect(accounts.outbox.to(email)).toHaveLength(1);
		await registration.verifyEmail(email, code);
		await expect(
			accounts.get(SessionService).login(email, 'other password', IP)
		).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });
		expect((await accounts.get(SessionService).login(email, signUp.password, IP)).user.email).toBe(
			email
		);
	});

	it('creates one account when the same address signs up twice at once', async () => {
		const results = await Promise.allSettled([
			registration.register(signUp, IP),
			registration.register({ ...signUp, name: 'Someone Else', password: 'other password' }, IP)
		]);

		expect(results.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
		const refused = results.find((r) => r.status === 'rejected');
		expect((refused?.reason as AppError).code).toBe('DUPLICATE_EMAIL');
		expect(accounts.users.count()).toBe(1);
		expect(accounts.outbox.to(email)).toHaveLength(1);
	});
});

describe('FR-AUTH-04: the account becomes active only with the right code', () => {
	beforeEach(async () => {
		await registration.register(signUp, IP);
	});

	it('activates the account on the right code, records it and consumes the code', async () => {
		await registration.verifyEmail(email, accounts.outbox.lastCode(email));

		const user = accounts.users.row(email);
		expect(user?.status).toBe('ACTIVE');
		expect(user?.verifiedAt).toBeInstanceOf(Date);
		expect(accounts.database.audit).toContainEqual(
			expect.objectContaining({
				action: 'auth.emailVerified',
				actorId: user?.id,
				targetId: user?.id
			})
		);
		expect(accounts.valkey.keys().filter((key) => key.startsWith('kp:code:verify:'))).toEqual([
			`kp:code:verify:${email}:cooldown`
		]);
	});

	it('answers a wrong code with the attempts left and keeps the account pending', async () => {
		const right = accounts.outbox.lastCode(email);
		const wrong = right === '000000' ? '111111' : '000000';

		const error = await failure(registration.verifyEmail(email, wrong));

		expect(answer(error)).toEqual({
			code: 'INVALID_CODE',
			message: 'That code is not correct. 4 attempts left.',
			fieldErrors: { code: 'Incorrect code.' },
			retryAfter: undefined
		});
		expect(accounts.users.row(email)?.status).toBe('PENDING');
	});

	it('answers an address without an account with NOT_FOUND', async () => {
		const error = await failure(registration.verifyEmail('lee@kaist.ac.kr', '123456'));

		expect(answer(error)).toEqual({
			code: 'NOT_FOUND',
			message: 'No pending registration for this email. Sign up first.',
			fieldErrors: { email: 'No pending registration for this email.' },
			retryAfter: undefined
		});
	});

	it('accepts verifying an already active account without changing it', async () => {
		await registration.verifyEmail(email, accounts.outbox.lastCode(email));
		const active = accounts.users.row(email);

		await registration.verifyEmail(email, '999999');

		expect(accounts.users.row(email)).toEqual(active);
	});
});

describe('FR-AUTH-05: a used-up or expired code is refused', () => {
	beforeEach(async () => {
		await registration.register(signUp, IP);
	});

	it('spends the code after 5 wrong attempts, even for the right code afterwards', async () => {
		const right = accounts.outbox.lastCode(email);
		const wrong = right === '000000' ? '111111' : '000000';
		const messages: string[] = [];
		for (let i = 0; i < 5; i++)
			messages.push((await failure(registration.verifyEmail(email, wrong))).message);

		expect(messages).toEqual([
			'That code is not correct. 4 attempts left.',
			'That code is not correct. 3 attempts left.',
			'That code is not correct. 2 attempts left.',
			'That code is not correct. 1 attempt left.',
			'Too many incorrect attempts. Request a new code.'
		]);
		expect(answer(await failure(registration.verifyEmail(email, right)))).toEqual({
			code: 'EXPIRED_CODE',
			message: 'This code has expired. Request a new code.',
			fieldErrors: { code: 'Code expired.' },
			retryAfter: undefined
		});
		expect(accounts.users.row(email)?.status).toBe('PENDING');
	});

	it('compares at most 5 of 20 guesses sent at once and refuses the rest unseen', async () => {
		const right = accounts.outbox.lastCode(email);
		const wrong = right === '000000' ? '111111' : '000000';

		const errors = await Promise.all(
			Array.from({ length: 20 }, () => failure(registration.verifyEmail(email, wrong)))
		);

		const compared = errors.filter((e) => e.code === 'INVALID_CODE').map((e) => e.message);
		expect(compared.sort()).toEqual([
			'That code is not correct. 1 attempt left.',
			'That code is not correct. 2 attempts left.',
			'That code is not correct. 3 attempts left.',
			'That code is not correct. 4 attempts left.',
			'Too many incorrect attempts. Request a new code.'
		]);
		expect(errors.filter((e) => e.code === 'EXPIRED_CODE')).toHaveLength(15);
		expect((await failure(registration.verifyEmail(email, right))).code).toBe('EXPIRED_CODE');
		expect(accounts.users.row(email)?.status).toBe('PENDING');
	});

	it('refuses the right code after 10 minutes', async () => {
		const right = accounts.outbox.lastCode(email);
		accounts.valkey.advance(600_000);

		expect((await failure(registration.verifyEmail(email, right))).code).toBe('EXPIRED_CODE');
	});

	it('still accepts the right code just before 10 minutes', async () => {
		const right = accounts.outbox.lastCode(email);
		accounts.valkey.advance(599_000);

		await registration.verifyEmail(email, right);
		expect(accounts.users.row(email)?.status).toBe('ACTIVE');
	});
});

describe('FR-AUTH-06: a new code can be requested after 60 seconds', () => {
	beforeEach(async () => {
		await registration.register(signUp, IP);
	});

	it('makes a resend right after sign-up wait for the interval', async () => {
		accounts.valkey.advance(15_000);

		expect(answer(await failure(registration.resend(email, IP)))).toEqual({
			code: 'RATE_LIMITED',
			message: 'You can request another code in 45 seconds.',
			fieldErrors: undefined,
			retryAfter: 45
		});
		expect(accounts.outbox.to(email)).toHaveLength(1);
	});

	it('sends a new code after the interval; the earlier code stops working', async () => {
		const first = accounts.outbox.lastCode(email);
		accounts.valkey.advance(60_000);

		expect(await registration.resend(email, IP)).toEqual({ retryAfter: 60 });

		expect(accounts.outbox.to(email)).toHaveLength(2);
		const second = accounts.outbox.lastCode(email);
		if (second !== first) {
			expect((await failure(registration.verifyEmail(email, first))).code).toBe('INVALID_CODE');
		}
		await registration.verifyEmail(email, second);
		expect(accounts.users.row(email)?.status).toBe('ACTIVE');
	});

	it('answers NOT_FOUND for an address that is not waiting for verification', async () => {
		accounts.users.add({ email: 'lee@kaist.ac.kr' });

		for (const address of ['lee@kaist.ac.kr', 'park@kaist.ac.kr'])
			expect(answer(await failure(registration.resend(address, IP)))).toEqual({
				code: 'NOT_FOUND',
				message: 'No pending registration for this email.',
				fieldErrors: { email: 'No pending registration for this email.' },
				retryAfter: undefined
			});
	});
});

describe('NFR-SEC-01: sign-ups are throttled per address and per client', () => {
	it('refuses the 11th sign-up for one address within an hour, then counts again', async () => {
		await registration.register(signUp, '198.51.100.0');
		for (let i = 1; i < 10; i++)
			expect((await failure(registration.register(signUp, `198.51.100.${i}`))).code).toBe(
				'DUPLICATE_EMAIL'
			);

		const error = await failure(registration.register(signUp, '198.51.100.99'));
		expect(error.code).toBe('RATE_LIMITED');
		expect(error.message).toMatch(/^Too many attempts\. Try again in \d+ minutes?\.$/);
		expect(error.retryAfter).toBeGreaterThan(0);

		accounts.valkey.advance(3_600_000);
		expect((await failure(registration.register(signUp, '198.51.100.99'))).code).toBe(
			'DUPLICATE_EMAIL'
		);
	});

	it('refuses the 31st sign-up from one client within an hour', async () => {
		for (let i = 0; i < 30; i++)
			await registration.register({ ...signUp, email: `student${i}@kaist.ac.kr` }, IP);

		const error = await failure(
			registration.register({ ...signUp, email: 'late@kaist.ac.kr' }, IP)
		);
		expect(error.code).toBe('RATE_LIMITED');
		expect(accounts.users.row('late@kaist.ac.kr')).toBeUndefined();
	});
});
