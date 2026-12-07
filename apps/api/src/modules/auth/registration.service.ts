/** Sign-up, email verification and code resend, as the route comments in `routes.ts` define them. */
import { Inject, Injectable } from '@nestjs/common';
import {
	VERIFICATION_RESEND_INTERVAL_SECONDS,
	type EvaluationRegistration,
	type RegisterBody
} from '@karketplace/contracts';
import { duplicateEmail, notFound, rateLimited } from '../../common/errors/app-error.js';
import { APP_CONFIG, type AppConfig } from '../../config/config.schema.js';
import { AccountsService } from '../users/accounts.service.js';
import { UsersService } from '../users/users.service.js';
import { AuthRateLimits } from './auth-rate-limits.js';
import { RATE_LIMITS, messages } from './auth.policy.js';
import { evaluationEmail } from './evaluation-email.js';
import { PasswordHasher } from './password-hasher.js';
import { VerificationCodes } from './verification-codes.js';

@Injectable()
export class RegistrationService {
	constructor(
		private readonly accounts: AccountsService,
		private readonly users: UsersService,
		private readonly passwords: PasswordHasher,
		private readonly codes: VerificationCodes,
		private readonly limits: AuthRateLimits,
		@Inject(APP_CONFIG) private readonly config: AppConfig
	) {}

	/**
	 * A new PENDING student and its first code. An email that already has an account, verified or
	 * not, → DUPLICATE_EMAIL and nothing changes: a pending student who lost the code asks for a
	 * new one with `resend`, and the password is changed only by a reset after verifying.
	 */
	async register(input: RegisterBody, ip: string): Promise<{ email: string }> {
		await this.limitRegistrations(input.email, ip);
		if (await this.users.findByEmail(input.email)) throw this.duplicate();
		const email = await this.createPending(input);
		await this.codes.claimResendSlot('verify', email);
		await this.codes.issue('verify', email);
		return { email };
	}

	async registerEvaluation(input: RegisterBody, ip: string): Promise<EvaluationRegistration> {
		if (!this.config.evaluationSignup) throw notFound('Evaluation signup is unavailable.');
		await this.limitRegistrations(input.email, ip);
		if (await this.users.findByEmail(input.email)) throw this.duplicate();
		const email = evaluationEmail(input.email, this.config.jweSecret);
		const existing = await this.users.findByEmail(email);
		if (existing) {
			if (
				existing.status !== 'PENDING' ||
				!(await this.passwords.verify(input.password, existing.passwordHash))
			) {
				throw this.duplicate();
			}
		} else {
			await this.createPending({ ...input, email });
		}
		const wait = await this.codes.claimResendSlot('verify', email);
		if (wait !== null) throw rateLimited(messages.resendWait(wait), wait);
		return { email, verificationCode: await this.codes.issueForEvaluation('verify', email) };
	}

	private limitRegistrations(email: string, ip: string): Promise<void> {
		return this.limits.enforce([RATE_LIMITS.registerIp, ip], [RATE_LIMITS.registerEmail, email]);
	}

	private async createPending(input: RegisterBody): Promise<string> {
		const passwordHash = await this.passwords.hash(input.password);
		const user = await this.accounts.createPending({
			email: input.email,
			displayName: input.name,
			passwordHash
		});
		if (!user) throw this.duplicate();
		return user.email;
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
