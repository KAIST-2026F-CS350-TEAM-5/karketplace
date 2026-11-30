/**
 * Six-digit codes for email verification and password reset. Generated with a CSPRNG, stored in
 * Valkey only as an HMAC (keyed from `JWE_SECRET`, bound to purpose and address), expire after
 * 10 minutes, allow 5 attempts, and reach the user only through `EmailSender`.
 */
import { Inject, Injectable } from '@nestjs/common';
import {
	VERIFICATION_CODE_LENGTH,
	VERIFICATION_CODE_TTL_SECONDS,
	VERIFICATION_RESEND_INTERVAL_SECONDS
} from '@karketplace/contracts';
import { createHmac, hkdfSync, randomInt, timingSafeEqual } from 'node:crypto';
import { expiredCode, invalidCode, type AppError } from '../../common/errors/app-error.js';
import { APP_CONFIG, type AppConfig } from '../../config/config.schema.js';
import { EmailSender } from '../../infrastructure/email/email-sender.port.js';
import {
	VerificationCodeStore,
	type CodePurpose
} from '../../infrastructure/valkey/valkey-stores.js';
import { CODE_MESSAGES, attemptsLeft, isSpent, messages } from './auth.policy.js';

const LIFETIME = `${VERIFICATION_CODE_TTL_SECONDS / 60} minutes`;

const EMAIL_TEXT: Record<CodePurpose, (code: string) => { subject: string; text: string }> = {
	verify: (code) => ({
		subject: 'Your Karketplace verification code',
		text: `Your Karketplace verification code is ${code}.\n\nIt expires in ${LIFETIME}. If you did not sign up, ignore this email.`
	}),
	reset: (code) => ({
		subject: 'Your Karketplace password reset code',
		text: `Your Karketplace password reset code is ${code}.\n\nIt expires in ${LIFETIME}. If you did not ask to reset your password, ignore this email; your password stays the same.`
	})
};

/** EXPIRED_CODE as the route of `purpose` words it. */
export function codeExpired(purpose: CodePurpose): AppError {
	return expiredCode(CODE_MESSAGES[purpose].expired, { code: messages.codeExpiredField });
}

@Injectable()
export class VerificationCodes {
	private readonly key: Buffer;

	constructor(
		private readonly store: VerificationCodeStore,
		private readonly email: EmailSender,
		@Inject(APP_CONFIG) config: AppConfig
	) {
		this.key = Buffer.from(
			hkdfSync('sha256', config.jweSecret, Buffer.alloc(0), 'karketplace:codes', 32)
		);
	}

	/**
	 * Take the 60-second resend slot for this address. `null` when taken now, otherwise the
	 * seconds left.
	 */
	claimResendSlot(purpose: CodePurpose, email: string): Promise<number | null> {
		return this.store.claimCooldown(purpose, email, VERIFICATION_RESEND_INTERVAL_SECONDS);
	}

	/** New code (the previous one stops working, attempts reset), stored, then emailed. */
	async issue(purpose: CodePurpose, email: string): Promise<void> {
		const code = randomInt(0, 10 ** VERIFICATION_CODE_LENGTH)
			.toString()
			.padStart(VERIFICATION_CODE_LENGTH, '0');
		await this.store.save(
			purpose,
			email,
			this.digest(purpose, email, code),
			VERIFICATION_CODE_TTL_SECONDS
		);
		await this.email.send({ to: email, ...EMAIL_TEXT[purpose](code) });
	}

	/**
	 * Accept the right code or throw the refusal the route of `purpose` answers: EXPIRED_CODE when
	 * there is no code, it has expired or its attempts are used; INVALID_CODE when it is wrong.
	 * Every call uses an attempt, counted atomically before comparing, so of any number of calls,
	 * also at once, at most 5 are compared. Does not consume a right code.
	 */
	async verify(purpose: CodePurpose, email: string, code: string): Promise<void> {
		const stored = await this.store.countAttempt(purpose, email);
		if (stored === null || isSpent(stored.attempts)) throw codeExpired(purpose);
		const expected = Buffer.from(stored.codeHash, 'hex');
		const actual = Buffer.from(this.digest(purpose, email, code), 'hex');
		if (expected.length === actual.length && timingSafeEqual(expected, actual)) return;
		throw invalidCode(CODE_MESSAGES[purpose].wrong(attemptsLeft(stored.attempts)), {
			code: messages.codeWrongField
		});
	}

	consume(purpose: CodePurpose, email: string): Promise<void> {
		return this.store.consume(purpose, email);
	}

	private digest(purpose: CodePurpose, email: string, code: string): string {
		return createHmac('sha256', this.key).update(`${purpose}\n${email}\n${code}`).digest('hex');
	}
}
