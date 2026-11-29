/**
 * Password reset by emailed code. `request` answers the same (204) whether or not the address has
 * an account, whether a code was sent, and whether the caller is over budget; the work that
 * differs (code + email) runs after the response decision, so timing does not tell either.
 */
import { Injectable, Logger } from '@nestjs/common';
import type { ResetPasswordBody } from '@karketplace/contracts';
import { AccountsService } from '../users/accounts.service.js';
import { UsersService, canSignIn } from '../users/users.service.js';
import { AuthRateLimits } from './auth-rate-limits.js';
import { RATE_LIMITS } from './auth.policy.js';
import { PasswordHasher } from './password-hasher.js';
import { VerificationCodes, codeExpired } from './verification-codes.js';

@Injectable()
export class PasswordResetService {
	private readonly logger = new Logger('PasswordReset');

	constructor(
		private readonly users: UsersService,
		private readonly accounts: AccountsService,
		private readonly passwords: PasswordHasher,
		private readonly codes: VerificationCodes,
		private readonly limits: AuthRateLimits
	) {}

	async request(email: string, ip: string): Promise<void> {
		const wait = await this.limits.check([RATE_LIMITS.resetRequestIp, ip]);
		if (wait !== null) return;
		void this.sendCode(email).catch((error: unknown) => {
			this.logger.error(`Reset code could not be sent: ${(error as Error).message}`);
		});
	}

	/** Right code → new password, `tokenVersion` + 1 (older sessions end), code consumed. */
	async reset(input: ResetPasswordBody, ip: string): Promise<void> {
		await this.limits.enforce([RATE_LIMITS.resetIp, ip]);
		await this.codes.verify('reset', input.email, input.code);
		// Spend the code before the slow hash so it cannot be replayed meanwhile.
		await this.codes.consume('reset', input.email);
		const user = await this.users.findByEmail(input.email);
		if (!user || !canSignIn(user)) throw codeExpired('reset');
		const hash = await this.passwords.hash(input.password);
		await this.accounts.replacePassword(user.id, hash);
	}

	/** Only verified accounts get a code, at most one per 60 seconds per address. */
	private async sendCode(email: string): Promise<void> {
		const user = await this.users.findByEmail(email);
		if (!user || !canSignIn(user)) return;
		if ((await this.codes.claimResendSlot('reset', email)) !== null) return;
		await this.codes.issue('reset', email);
	}
}
