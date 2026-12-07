/**
 * Auth rules without I/O: attempt arithmetic, rate-limit budgets and the user-facing messages
 * from the route comments in `packages/contracts/src/routes.ts`. Code lifetimes and limits are
 * the contract's `VERIFICATION_*` constants.
 */
import { VERIFICATION_MAX_ATTEMPTS } from '@karketplace/contracts';
import type { CodePurpose } from '../../infrastructure/valkey/valkey-stores.js';

/**
 * `attempt` is the number of this check of a code (1 for the first), counted before comparing.
 * Past the limit the code is spent: refused as expired without being compared.
 */
export function isSpent(attempt: number): boolean {
	return attempt > VERIFICATION_MAX_ATTEMPTS;
}

/** Attempts left after a wrong code on check number `attempt`. */
export function attemptsLeft(attempt: number): number {
	return Math.max(0, VERIFICATION_MAX_ATTEMPTS - attempt);
}

/** How a refused code is worded for each purpose (the verifyEmail and resetPassword routes). */
export const CODE_MESSAGES: Record<
	CodePurpose,
	{ expired: string; wrong: (attemptsLeft: number) => string }
> = {
	verify: {
		expired: 'This code has expired. Request a new code.',
		wrong: (left) =>
			left > 0
				? `That code is not correct. ${left} ${left === 1 ? 'attempt' : 'attempts'} left.`
				: 'Too many incorrect attempts. Request a new code.'
	},
	reset: {
		expired: 'This reset code has expired. Request a new one.',
		wrong: () => 'That code is not correct.'
	}
};

export const messages = {
	duplicateEmail: 'An account with this email already exists. Sign in instead.',
	duplicateEmailField: 'This email is already registered.',
	noPendingSignUp: 'No pending registration for this email. Sign up first.',
	/** The resend message, and the email field message of both NOT_FOUND answers. */
	noPending: 'No pending registration for this email.',
	/** requestEvaluationPasswordReset's NOT_FOUND, also the email field's message. */
	noEvaluationAccount: 'No evaluation account uses this address.',
	codeExpiredField: 'Code expired.',
	codeWrongField: 'Incorrect code.',
	adminOnly: 'Only administrators can use moderation tools.',
	resendWait(seconds: number): string {
		return `You can request another code in ${seconds} ${seconds === 1 ? 'second' : 'seconds'}.`;
	},
	tooManyAttempts(seconds: number): string {
		const minutes = Math.ceil(seconds / 60);
		return seconds < 60
			? `Too many attempts. Try again in ${seconds} ${seconds === 1 ? 'second' : 'seconds'}.`
			: `Too many attempts. Try again in ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}.`;
	}
} as const;

/**
 * Fixed-window budgets per bucket. Generous enough for a person testing by hand, tight enough to
 * stop scripted guessing. Keys are the client IP or the normalized email.
 */
export const RATE_LIMITS = {
	/** Sign-ups from one IP / for one address. */
	registerIp: { bucket: 'register:ip', limit: 30, windowSeconds: 3600 },
	registerEmail: { bucket: 'register:email', limit: 10, windowSeconds: 3600 },
	/** Sign-in attempts; the email bucket is cleared by a successful sign-in. */
	loginIp: { bucket: 'login:ip', limit: 60, windowSeconds: 900 },
	loginEmail: { bucket: 'login:email', limit: 10, windowSeconds: 900 },
	/** Code resends from one IP (the per-address 60 s cooldown applies too). */
	resendIp: { bucket: 'resend:ip', limit: 30, windowSeconds: 3600 },
	/** Reset-code requests from one IP; over budget nothing is sent (the route always says 204). */
	resetRequestIp: { bucket: 'reset-request:ip', limit: 30, windowSeconds: 3600 },
	/** Reset submissions from one IP. */
	resetIp: { bucket: 'reset:ip', limit: 30, windowSeconds: 900 }
} as const;

export type RateLimitRule = (typeof RATE_LIMITS)[keyof typeof RATE_LIMITS];
