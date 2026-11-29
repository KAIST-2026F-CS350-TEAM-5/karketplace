import {
	VERIFICATION_CODE_TTL_SECONDS,
	VERIFICATION_MAX_ATTEMPTS,
	VERIFICATION_RESEND_INTERVAL_SECONDS
} from '@karketplace/contracts';
import { describe, expect, it } from 'vitest';
import {
	CODE_MESSAGES,
	RATE_LIMITS,
	attemptsLeft,
	isSpent,
	messages
} from '../../src/modules/auth/auth.policy.js';

describe('FR-AUTH-05: a code lives 10 minutes and allows 5 attempts', () => {
	it('uses the lifetimes of SDD 5.7.3', () => {
		expect(VERIFICATION_CODE_TTL_SECONDS).toBe(600);
		expect(VERIFICATION_MAX_ATTEMPTS).toBe(5);
	});

	it('compares the first 5 checks of a code and treats later ones as spent', () => {
		expect(isSpent(1)).toBe(false);
		expect(isSpent(5)).toBe(false);
		expect(isSpent(6)).toBe(true);
		expect(isSpent(20)).toBe(true);
	});

	it('counts the attempts left down to zero', () => {
		expect(attemptsLeft(1)).toBe(4);
		expect(attemptsLeft(4)).toBe(1);
		expect(attemptsLeft(5)).toBe(0);
		expect(attemptsLeft(9)).toBe(0);
	});

	it('tells how many attempts are left, then to request a new code', () => {
		expect(CODE_MESSAGES.verify.wrong(4)).toBe('That code is not correct. 4 attempts left.');
		expect(CODE_MESSAGES.verify.wrong(1)).toBe('That code is not correct. 1 attempt left.');
		expect(CODE_MESSAGES.verify.wrong(0)).toBe('Too many incorrect attempts. Request a new code.');
	});
});

describe('FR-AUTH-06: a new code can be requested after 60 seconds', () => {
	it('uses the interval of SDD 5.7.3 and says how long to wait', () => {
		expect(VERIFICATION_RESEND_INTERVAL_SECONDS).toBe(60);
		expect(messages.resendWait(45)).toBe('You can request another code in 45 seconds.');
		expect(messages.resendWait(1)).toBe('You can request another code in 1 second.');
	});
});

describe('NFR-SEC-01: repeated sign-in, sign-up and code attempts are throttled', () => {
	it('words the wait in seconds under a minute and in whole minutes above', () => {
		expect(messages.tooManyAttempts(1)).toBe('Too many attempts. Try again in 1 second.');
		expect(messages.tooManyAttempts(59)).toBe('Too many attempts. Try again in 59 seconds.');
		expect(messages.tooManyAttempts(60)).toBe('Too many attempts. Try again in 1 minute.');
		expect(messages.tooManyAttempts(61)).toBe('Too many attempts. Try again in 2 minutes.');
		expect(messages.tooManyAttempts(900)).toBe('Too many attempts. Try again in 15 minutes.');
	});

	it('limits sign-in per address more tightly than per client', () => {
		expect(RATE_LIMITS.loginEmail.limit).toBeLessThan(RATE_LIMITS.loginIp.limit);
		expect(RATE_LIMITS.registerEmail.limit).toBeLessThan(RATE_LIMITS.registerIp.limit);
		const buckets = Object.values(RATE_LIMITS).map((rule) => rule.bucket);
		expect(new Set(buckets).size).toBe(buckets.length);
	});
});
