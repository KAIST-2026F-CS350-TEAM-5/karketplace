/**
 * Audit log (SDD 5.3.3): login, logout/token revocation, password reset, reservation, completion,
 * content removal, restriction changes and role grants. Call it inside the service method that
 * makes the change, so the entry commits or rolls back with it:
 *
 *   await this.audit.record({ action: 'listing.removedByAdmin', actorId: adminId,
 *                             targetType: 'Listing', targetId: listing.id });
 *
 * `metadata` must never hold passwords, codes, tokens, cookies, chat bodies or meeting locations.
 */
import { Injectable } from '@nestjs/common';
import { TransactionHost } from '@nestjs-cls/transactional';
import type { Prisma } from '../../generated/prisma/client.js';
import { currentRequestId } from '../http/request-context.js';
import { PrismaRepository, type PrismaTx } from '../persistence/prisma-repository.js';

export type AuditAction =
	| 'auth.login'
	| 'auth.logout'
	| 'auth.passwordReset'
	| 'auth.emailVerified'
	| 'transaction.reserved'
	| 'transaction.completed'
	| 'transaction.canceled'
	| 'listing.removed'
	| 'listing.removedByAdmin'
	| 'listing.completedExternally'
	| 'request.removed'
	| 'request.removedByAdmin'
	| 'review.submitted'
	| 'restriction.created'
	| 'restriction.lifted'
	| 'report.contentRemoved'
	| 'report.resolved'
	| 'user.roleGranted';

export type AuditTargetType =
	| 'User'
	| 'Listing'
	| 'ItemRequest'
	| 'Transaction'
	| 'Report'
	| 'UserRestriction'
	| 'Session';

export interface AuditEntry {
	action: AuditAction;
	/** `null` for the system (jobs, CLI). */
	actorId: string | null;
	targetType: AuditTargetType;
	targetId?: string | null;
	metadata?: Record<string, string | number | boolean | null>;
}

@Injectable()
export class AuditLogService extends PrismaRepository {
	constructor(txHost: TransactionHost<PrismaTx>) {
		super(txHost);
	}

	async record(entry: AuditEntry): Promise<void> {
		await this.db.auditLog.create({
			data: {
				action: entry.action,
				actorId: entry.actorId,
				targetType: entry.targetType,
				targetId: entry.targetId ?? null,
				requestId: currentRequestId() ?? null,
				...(entry.metadata ? { metadata: entry.metadata as Prisma.InputJsonValue } : {})
			}
		});
	}

	/** Whether an entry with this action and target was recorded (indexed by target). */
	async hasEntry(entry: {
		action: AuditAction;
		targetType: AuditTargetType;
		targetId: string;
	}): Promise<boolean> {
		const found = await this.db.auditLog.findFirst({
			where: { action: entry.action, targetType: entry.targetType, targetId: entry.targetId },
			select: { id: true }
		});
		return found !== null;
	}
}
