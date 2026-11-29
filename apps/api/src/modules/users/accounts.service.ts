import { Injectable } from '@nestjs/common';
import { AuditLogService } from '../../common/audit/audit-log.service.js';
import { EventBus } from '../../common/events/event-bus.js';
import { Transactional } from '../../common/persistence/transactional.js';
import { isUniqueViolation } from '../../common/persistence/unique-violation.js';
import { UserRepository, type NewPendingUser, type UserRecord } from './user.repository.js';
import { canSignIn } from './users.policy.js';

export type GrantAdminResult =
	| { outcome: 'granted'; user: UserRecord }
	| { outcome: 'alreadyAdmin'; user: UserRecord }
	| { outcome: 'notFound' }
	| { outcome: 'notVerified'; user: UserRecord };

/**
 * Account writes. Callers: the auth module (sign-up, verification, password reset) and the
 * `admin:grant` command. Feature modules have no reason to use it.
 */
@Injectable()
export class AccountsService {
	constructor(
		private readonly users: UserRepository,
		private readonly audit: AuditLogService,
		private readonly events: EventBus
	) {}

	/**
	 * A new PENDING student, or `null` when the email already has an account (also one created by
	 * a concurrent sign-up). One insert, so no transaction: the unique index on `email` decides,
	 * and its violation is caught here instead of aborting an open transaction.
	 */
	async createPending(input: NewPendingUser): Promise<UserRecord | null> {
		try {
			return await this.users.createPending(input);
		} catch (error) {
			if (isUniqueViolation(error)) return null;
			throw error;
		}
	}

	@Transactional()
	async activate(user: UserRecord): Promise<UserRecord> {
		if (user.status === 'ACTIVE') return user;
		const active = await this.users.activate(user.id, new Date());
		await this.audit.record({
			action: 'auth.emailVerified',
			actorId: user.id,
			targetType: 'User',
			targetId: user.id
		});
		return active;
	}

	/** New password; bumps `tokenVersion` so every earlier session stops working. */
	@Transactional()
	async replacePassword(userId: string, passwordHash: string): Promise<UserRecord> {
		const user = await this.users.replacePassword(userId, passwordHash);
		await this.audit.record({
			action: 'auth.passwordReset',
			actorId: userId,
			targetType: 'User',
			targetId: userId,
			metadata: { tokenVersion: user.tokenVersion }
		});
		await this.events.publish('user.passwordReset', { userId });
		return user;
	}

	/** `admin:grant`: only a verified (ACTIVE) account can become an administrator. */
	@Transactional()
	async grantAdmin(email: string): Promise<GrantAdminResult> {
		const user = await this.users.findByEmail(email);
		if (!user) return { outcome: 'notFound' };
		if (!canSignIn(user)) return { outcome: 'notVerified', user };
		if (user.role === 'ADMIN') return { outcome: 'alreadyAdmin', user };
		const granted = await this.users.setRole(user.id, 'ADMIN');
		await this.audit.record({
			action: 'user.roleGranted',
			actorId: null,
			targetType: 'User',
			targetId: user.id,
			metadata: { role: 'ADMIN', via: 'cli' }
		});
		await this.events.publish('account.changed', { userId: user.id });
		return { outcome: 'granted', user: granted };
	}
}
