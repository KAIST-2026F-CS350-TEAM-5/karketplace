import { setImmediate as settle } from 'node:timers/promises';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppError } from '../../src/common/errors/app-error.js';
import { PasswordResetService } from '../../src/modules/auth/password-reset.service.js';
import { RegistrationService } from '../../src/modules/auth/registration.service.js';
import { SessionService } from '../../src/modules/auth/session.service.js';
import type { UserRecord } from '../../src/modules/users/user.repository.js';
import { startAccounts, type Accounts } from './support/accounts.js';

const IP = '203.0.113.7';
const email = 'kim@kaist.ac.kr';
const oldPassword = 'old password';
const newPassword = 'new password';

let accounts: Accounts;
let reset: PasswordResetService;
let sessions: SessionService;
let kim: UserRecord;

beforeEach(async () => {
	accounts = await startAccounts();
	reset = accounts.get(PasswordResetService);
	sessions = accounts.get(SessionService);
	kim = accounts.users.add({ email }, oldPassword);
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

/** Ask for a reset code and wait until it is in the outbox. */
async function requestCode(address = email): Promise<string> {
	const before = accounts.outbox.to(address).length;
	await reset.request(address, IP);
	await vi.waitFor(() => expect(accounts.outbox.to(address)).toHaveLength(before + 1));
	return accounts.outbox.lastCode(address);
}

/** Let the background send of `request` finish. */
async function settled(): Promise<void> {
	for (let i = 0; i < 5; i++) await settle();
}

describe('FR-AUTH-10: a password is reset with an emailed code', () => {
	it('emails a reset code to an active account', async () => {
		await requestCode();

		expect(accounts.outbox.to(email).at(-1)?.subject).toBe('Your Karketplace password reset code');
	});

	it('answers the same and sends nothing for an unknown or pending address', async () => {
		accounts.users.add({ email: 'new@kaist.ac.kr', status: 'PENDING', verifiedAt: null });

		await expect(reset.request('lee@kaist.ac.kr', IP)).resolves.toBeUndefined();
		await expect(reset.request('new@kaist.ac.kr', IP)).resolves.toBeUndefined();
		await settled();

		expect(accounts.outbox.sent).toEqual([]);
	});

	it('sends no second code within 60 seconds of the first', async () => {
		await requestCode();
		await reset.request(email, IP);
		await settled();
		expect(accounts.outbox.to(email)).toHaveLength(1);

		accounts.valkey.advance(60_000);
		await requestCode();
		expect(accounts.outbox.to(email)).toHaveLength(2);
	});

	it('replaces the password on the right code: the old one and every session stop working', async () => {
		const before = await sessions.login(email, oldPassword, IP);
		const code = await requestCode();

		await reset.reset({ email, code, password: newPassword }, IP);

		expect(await sessions.authenticate(before.token)).toBeNull();
		expect((await failure(sessions.login(email, oldPassword, IP))).code).toBe(
			'INVALID_CREDENTIALS'
		);
		expect((await sessions.login(email, newPassword, IP)).user.id).toBe(kim.id);
		expect(accounts.database.audit).toContainEqual(
			expect.objectContaining({
				action: 'auth.passwordReset',
				actorId: kim.id,
				metadata: { tokenVersion: kim.tokenVersion + 1 }
			})
		);
		expect(accounts.events).toContainEqual(
			expect.objectContaining({ name: 'user.passwordReset', payload: { userId: kim.id } })
		);
	});

	it('uses a code once', async () => {
		const code = await requestCode();
		await reset.reset({ email, code, password: newPassword }, IP);

		expect(
			answer(await failure(reset.reset({ email, code, password: 'third password' }, IP)))
		).toEqual({
			code: 'EXPIRED_CODE',
			message: 'This reset code has expired. Request a new one.',
			fieldErrors: { code: 'Code expired.' }
		});
	});

	it('answers a wrong code without counting it as expired, and keeps the password', async () => {
		const code = await requestCode();
		const wrong = code === '000000' ? '111111' : '000000';

		expect(
			answer(await failure(reset.reset({ email, code: wrong, password: newPassword }, IP)))
		).toEqual({
			code: 'INVALID_CODE',
			message: 'That code is not correct.',
			fieldErrors: { code: 'Incorrect code.' }
		});
		expect((await sessions.login(email, oldPassword, IP)).user.id).toBe(kim.id);
	});

	it('refuses a code after 10 minutes, or after 5 wrong attempts', async () => {
		const code = await requestCode();
		const wrong = code === '000000' ? '111111' : '000000';
		for (let i = 0; i < 5; i++)
			await failure(reset.reset({ email, code: wrong, password: newPassword }, IP));

		expect((await failure(reset.reset({ email, code, password: newPassword }, IP))).code).toBe(
			'EXPIRED_CODE'
		);

		accounts.valkey.advance(60_000);
		const fresh = await requestCode();
		accounts.valkey.advance(600_000);
		expect(
			(await failure(reset.reset({ email, code: fresh, password: newPassword }, IP))).code
		).toBe('EXPIRED_CODE');
	});

	it('compares at most 5 of 20 codes submitted at once and keeps the password', async () => {
		const code = await requestCode();
		const wrong = code === '000000' ? '111111' : '000000';

		const errors = await Promise.all(
			Array.from({ length: 20 }, () =>
				failure(reset.reset({ email, code: wrong, password: newPassword }, IP))
			)
		);

		expect(errors.filter((e) => e.code === 'INVALID_CODE')).toHaveLength(5);
		expect(errors.filter((e) => e.code === 'EXPIRED_CODE')).toHaveLength(15);
		expect((await failure(reset.reset({ email, code, password: newPassword }, IP))).code).toBe(
			'EXPIRED_CODE'
		);
		expect((await sessions.login(email, oldPassword, IP)).user.id).toBe(kim.id);
	});

	it('answers EXPIRED_CODE when nothing was requested', async () => {
		expect(
			(await failure(reset.reset({ email, code: '123456', password: newPassword }, IP))).code
		).toBe('EXPIRED_CODE');
	});
});

describe('FR-AUTH-10: an evaluation account gets its reset code on screen', () => {
	const signInEmail = 'evaluator@kaist.ac.kr';
	const noAccount = {
		code: 'NOT_FOUND',
		message: 'No evaluation account uses this address.',
		fieldErrors: { email: 'No evaluation account uses this address.' }
	};
	let evaluation: Accounts;
	let resets: PasswordResetService;

	beforeEach(async () => {
		evaluation = await startAccounts({ PUBLIC_EVALUATION_SIGNUP: 'true' });
		resets = evaluation.get(PasswordResetService);
	});

	afterEach(async () => {
		await evaluation.close();
	});

	/** Sign up through evaluation signup; verify unless `pending`. Returns the generated address. */
	async function evaluationAccount(address = signInEmail, pending = false): Promise<string> {
		const registrations = evaluation.get(RegistrationService);
		const receipt = await registrations.registerEvaluation(
			{ name: 'Evaluator', email: address, password: oldPassword },
			IP
		);
		if (!pending) await registrations.verifyEmail(receipt.email, receipt.verificationCode);
		return receipt.email;
	}

	it('is unavailable while evaluation signup is off', async () => {
		expect(answer(await failure(reset.requestEvaluation(email, IP)))).toEqual({
			code: 'NOT_FOUND',
			message: 'Evaluation password reset is unavailable.',
			fieldErrors: undefined
		});
		expect(accounts.valkey.keys()).not.toContain(`kp:code:reset:${email}`);
	});

	it('answers a code for the generated address that resets the password, and emails nothing', async () => {
		const generated = await evaluationAccount();
		const evaluationSessions = evaluation.get(SessionService);
		const { token } = await evaluationSessions.login(signInEmail, oldPassword, IP);

		const answer = await resets.requestEvaluation(signInEmail, IP);
		expect(answer.email).toBe(generated);
		expect(answer.resetCode).toMatch(/^\d{6}$/);
		expect(evaluation.outbox.sent).toEqual([]);

		await resets.reset({ email: answer.email, code: answer.resetCode, password: newPassword }, IP);
		expect((await failure(evaluationSessions.login(signInEmail, oldPassword, IP))).code).toBe(
			'INVALID_CREDENTIALS'
		);
		const { user } = await evaluationSessions.login(signInEmail, newPassword, IP);
		expect(user.email).toBe(generated);
		expect(await evaluationSessions.authenticate(token)).toBeNull();
	});

	it('answers a new code only 60 seconds after the previous one', async () => {
		await evaluationAccount();
		await resets.requestEvaluation(signInEmail, IP);

		const early = await failure(resets.requestEvaluation(signInEmail, IP));
		expect(early).toMatchObject({ code: 'RATE_LIMITED', retryAfter: 60 });
		expect(early.message).toBe('You can request another code in 60 seconds.');

		evaluation.valkey.advance(60_000);
		const later = await resets.requestEvaluation(signInEmail, IP);
		await resets.reset({ email: later.email, code: later.resetCode, password: newPassword }, IP);
	});

	it('gives no code for an unknown address, an unverified evaluation account, or an address with an account of its own', async () => {
		expect(answer(await failure(resets.requestEvaluation('nobody@kaist.ac.kr', IP)))).toEqual(
			noAccount
		);

		await evaluationAccount('pending@kaist.ac.kr', true);
		expect(answer(await failure(resets.requestEvaluation('pending@kaist.ac.kr', IP)))).toEqual(
			noAccount
		);

		const generated = await evaluationAccount();
		evaluation.users.add({ email: signInEmail }, 'owner password');
		expect(answer(await failure(resets.requestEvaluation(signInEmail, IP)))).toEqual(noAccount);

		expect(evaluation.valkey.keys().filter((key) => key.startsWith('kp:code:reset:'))).toEqual([]);
		expect(evaluation.valkey.keys()).not.toContain(`kp:code:reset:${generated}`);
		expect(evaluation.outbox.sent).toEqual([]);
	});

	it('refuses the 31st request from one client within an hour', async () => {
		for (let i = 0; i < 30; i++)
			await failure(resets.requestEvaluation(`nobody${i}@kaist.ac.kr`, IP));

		expect((await failure(resets.requestEvaluation(signInEmail, IP))).code).toBe('RATE_LIMITED');
	});
});

describe('NFR-SEC-01: reset requests and submissions are throttled per client', () => {
	it('quietly stops sending after 30 requests from one client in an hour', async () => {
		for (let i = 0; i < 30; i++) await reset.request(`nobody${i}@kaist.ac.kr`, IP);

		await reset.request(email, IP);
		await settled();
		expect(accounts.outbox.to(email)).toEqual([]);
	});

	it('refuses the 31st submission from one client within 15 minutes', async () => {
		for (let i = 0; i < 30; i++)
			await failure(reset.reset({ email, code: '123456', password: newPassword }, IP));

		expect(
			(await failure(reset.reset({ email, code: '123456', password: newPassword }, IP))).code
		).toBe('RATE_LIMITED');
	});
});
