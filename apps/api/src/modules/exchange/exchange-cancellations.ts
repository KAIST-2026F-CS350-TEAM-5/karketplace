/**
 * Ending a transaction as CANCELED, shared by the cancel route, first-proposal decline/withdraw,
 * competing reservations, the listing lifecycle hooks and the overdue job. Callers hold the
 * listing row lock (and the transaction's) and run inside `@Transactional()`.
 */
import { Injectable } from '@nestjs/common';
import { AuditLogService } from '../../common/audit/audit-log.service.js';
import { AppError } from '../../common/errors/app-error.js';
import { EventBus } from '../../common/events/event-bus.js';
import { ListingStateService } from '../listings/listing-state.service.js';
import { MessageService } from '../conversations/message.service.js';
import {
	decideTransaction,
	statusesMovedBy,
	SYSTEM,
	type ExchangeActor,
	type TransactionAction
} from './exchange.policy.js';
import {
	ArrangementRepository,
	TransactionRepository,
	type TransactionRecord
} from './transaction.repository.js';

export interface CancelOptions {
	/** `cancel` / `decline` / `withdraw` by a participant, `systemCancel` by the system. */
	action: Extract<TransactionAction, 'cancel' | 'decline' | 'withdraw' | 'systemCancel'>;
	actor: ExchangeActor;
	/** The arrangement's proposer, for `decline` / `withdraw`. */
	proposedById?: string;
	/** Stored as `cancelReason` (system cancels). */
	reason: string | null;
	/** Return a RESERVED listing to AVAILABLE when the transaction was AGREED. */
	releaseListing: boolean;
	/**
	 * System message to post; receives whether the listing was released. `null` posts nothing
	 * (the caller posts its own).
	 */
	message: ((released: boolean) => string) | null;
	/**
	 * Who gets a TRANSACTION_CANCELED notification (`transaction.canceled`). `null`: publish no
	 * `transaction.canceled` (the caller publishes its own event, e.g. `exchange.rejected`).
	 */
	notifyUserIds: string[] | null;
}

@Injectable()
export class ExchangeCancellations {
	constructor(
		private readonly transactions: TransactionRepository,
		private readonly arrangements: ArrangementRepository,
		private readonly listingState: ListingStateService,
		private readonly messages: MessageService,
		private readonly events: EventBus,
		private readonly audit: AuditLogService
	) {}

	/** Cancel one locked transaction through the table. Returns the updated row. */
	async cancel(tx: TransactionRecord, options: CancelOptions): Promise<TransactionRecord> {
		const verdict = decideTransaction(options.action, tx, options.actor, options.proposedById);
		if (!verdict.ok) throw new AppError(verdict.code, verdict.message);
		const now = new Date();
		const wasAgreed = tx.status === 'AGREED';
		const updated = await this.transactions.update(tx.id, {
			status: verdict.to,
			canceledAt: now,
			canceledById: options.actor.userId,
			cancelReason: options.reason
		});
		await this.arrangements.decideAll(tx.id, statusesMovedBy('cancel'), 'CANCELED', now);
		let released = false;
		if (wasAgreed && options.releaseListing) {
			const listing = await this.listingState.release(tx.listingId);
			released = listing.status === 'AVAILABLE';
		}
		if (options.message) {
			await this.messages.postSystemMessage(tx.conversationId, options.message(released));
		}
		if (options.notifyUserIds) {
			await this.events.publish('transaction.canceled', {
				transactionId: tx.id,
				conversationId: tx.conversationId,
				listingId: tx.listingId,
				canceledById: options.actor.userId,
				participantIds: [tx.providerId, tx.receiverId],
				notifyUserIds: options.notifyUserIds
			});
		}
		await this.audit.record({
			action: 'transaction.canceled',
			actorId: options.actor.userId,
			targetType: 'Transaction',
			targetId: tx.id,
			metadata: { from: tx.status, listingReleased: released }
		});
		return updated;
	}

	/**
	 * "Cancel open transactions of listing L (reason R)": every transaction of the listing in
	 * `statuses` (except `exceptId`) becomes CANCELED by the system, its PROPOSED/ACCEPTED
	 * arrangements CANCELED, R posted in its conversation, both participants notified. The listing
	 * is not released (it is being reserved, removed or completed by the caller). Returns the count.
	 */
	async cancelOpenOfListing(
		listingId: string,
		reason: string,
		statuses: readonly ('PROPOSED' | 'AGREED')[],
		exceptId?: string
	): Promise<number> {
		const open = await this.transactions.findByListing(listingId, statuses);
		let count = 0;
		for (const candidate of open) {
			if (candidate.id === exceptId) continue;
			const tx = await this.transactions.lockById(candidate.id);
			if (!tx || !statuses.includes(tx.status as 'PROPOSED' | 'AGREED')) continue;
			await this.cancel(tx, {
				action: 'systemCancel',
				actor: SYSTEM,
				reason,
				releaseListing: false,
				message: () => reason,
				notifyUserIds: [tx.providerId, tx.receiverId]
			});
			count += 1;
		}
		return count;
	}
}
