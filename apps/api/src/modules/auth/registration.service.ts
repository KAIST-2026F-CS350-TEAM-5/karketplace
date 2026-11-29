/** Sign-up, email verification and code resend, as the route comments in `routes.ts` define them. */
import { Injectable } from '@nestjs/common';
import { VERIFICATION_RESEND_INTERVAL_SECONDS, type RegisterBody } from '@karketplace/contracts';
import { duplicateEmail, notFound, rateLimited } from '../../common/errors/app-error.js';
import { AccountsService } from '../users/accounts.service.js';
import { UsersService } from '../users/users.service.js';
import { AuthRateLimits } from './auth-rate-limits.js';
import { RATE_LIMITS, messages } from './auth.policy.js';
import { PasswordHasher } from './password-hasher.js';
import { VerificationCodes } from './verification-codes.js';

@Injectable()
export class RegistrationService {
	constructor(
		private readonly accounts: AccountsService,
		private readonly users: UsersService,
		private readonly passwords: PasswordHasher,
		private readonly codes: VerificationCodes,
		private readonly limits: AuthRateLimits
	) {}

	/**
	 * A new PENDING student and its first code. An email that already has an account, verified or
	 * not, → DUPLICATE_EMAIL and nothing changes: a pending student who lost the code asks for a
	 * new one with `resend`, and the password is changed only by a reset after verifying.
	 */
	async register(input: RegisterBody, ip: string): Promise<{ email: string }> {
		await this.limits.enforce(
			[RATE_LIMITS.registerIp, ip],
			[RATE_LIMITS.registerEmail, input.email]
		);
		if (await this.users.findByEmail(input.email)) throw this.duplicate();
		const passwordHash = await this.passwords.hash(input.password);
		const user = await this.accounts.createPending({
			email: input.email,
			displayName: input.name,
			passwordHash
		});
		if (!user) throw this.duplicate();
		// Starts the resend window, so a resend right after sign-up waits for it.
		await this.codes.claimResendSlot('verify', user.email);
		await this.codes.issue('verify', user.email);
		return { email: user.email };
	}

	/** Activates the account on the right code. Does not sign in. */
	async verifyEmail(email: string, code: string): Promise<void> {
		const user = await this.users.findByEmail(email);
		if (!user) throw notFound(messages.noPendingSignUp, { email: messages.noPending });
		if (user.status === 'ACTIVE') return;
		await this.codes.verify('verify', email, code);
		await this.accounts.activate(user);
		await this.codes.consume('verify', email);
	}

	async resend(email: string, ip: string): Promise<{ retryAfter: number }> {
		await this.limits.enforce([RATE_LIMITS.resendIp, ip]);
		const user = await this.users.findByEmail(email);
		if (!user || user.status !== 'PENDING') {
			throw notFound(messages.noPending, { email: messages.noPending });
		}
		const wait = await this.codes.claimResendSlot('verify', email);
		if (wait !== null) throw rateLimited(messages.resendWait(wait), wait);
		await this.codes.issue('verify', email);
		return { retryAfter: VERIFICATION_RESEND_INTERVAL_SECONDS };
	}

	private duplicate() {
		return duplicateEmail(messages.duplicateEmail, { email: messages.duplicateEmailField });
	}
}
