/**
 * Ground rule 7, for the scheduled-jobs module:
 *
 *   const result = await this.overdue.cancelOverdue(new Date());   // under a JobLock
 *
 * - An AGREED transaction whose accepted arrangement was scheduled more than 24 hours before `now`
 *   (and so is not COMPLETED) is canceled by the system, its listing released, a system message
 *   posted, both participants notified (`transaction.canceled`).
 * - An active transaction with a PROPOSED arrangement scheduled before `now`: a first proposal
 *   (transaction PROPOSED) cancels the transaction the same way (no release: nothing reserved); a
 *   change proposal on an AGREED transaction is canceled alone and the agreement stays
 *   (`exchange.expired`).
 * Each transaction is handled in its own database transaction under the listing and transaction
 * locks and re-checked there, so a failure skips only that one and a second run changes nothing.
 */
import { Injectable, Logger } from '@nestjs/common';
import { EventBus } from '../../common/events/event-bus.js';
import { Transactional } from '../../common/persistence/transactional.js';
import { MessageService } from '../conversations/message.service.js';
import { ExchangeCancellations } from './exchange-cancellations.js';
import { agreedOverdueBefore, CANCEL_REASONS, SYSTEM, SYSTEM_MESSAGES } from './exchange.policy.js';
import { currentArrangements } from './exchange.views.js';
import {
	ArrangementRepository,
	TransactionRepository,
	type TransactionRecord
} from './transaction.repository.js';

export interface OverdueResult {
	/** AGREED transactions canceled 24 h after their time. */
	agreedCanceled: number;
	/** PROPOSED transactions canceled because the first proposal's time passed. */
	proposalsCanceled: number;
	/** Change proposals on AGREED transactions canceled because their time passed. */
	changesExpired: number;
	/** Transactions whose handling threw (logged; retried on the next run). */
	failed: number;
}

type Outcome = 'agreedCanceled' | 'proposalsCanceled' | 'changesExpired' | null;

@Injectable()
export class ExchangeOverdueService {
	private readonly logger = new Logger('ExchangeOverdue');

	constructor(
		private readonly transactions: TransactionRepository,
		private readonly arrangements: ArrangementRepository,
		private readonly cancellations: ExchangeCancellations,
		private readonly messages: MessageService,
		private readonly events: EventBus
	) {}

	async cancelOverdue(now: Date = new Date()): Promise<OverdueResult> {
		const result: OverdueResult = {
			agreedCanceled: 0,
			proposalsCanceled: 0,
			changesExpired: 0,
			failed: 0
		};
		const { agreed, proposals } = await this.transactions.findOverdueIds({
			scheduledBefore: agreedOverdueBefore(now),
			proposedBefore: now
		});
		const ids = [...new Set([...agreed, ...proposals])];
		for (const id of ids) {
			try {
				const outcome = await this.handle(id, now);
				if (outcome) result[outcome] += 1;
			} catch (error) {
				result.failed += 1;
				this.logger.error(
					`Overdue handling failed for transaction ${id}`,
					error instanceof Error ? error.stack : String(error)
				);
			}
		}
		if (ids.length > 0) {
			this.logger.log(
				`Overdue exchanges: ${result.agreedCanceled} agreed canceled, ${result.proposalsCanceled} proposals canceled, ${result.changesExpired} changes expired, ${result.failed} failed`
			);
		}
		return result;
	}

	/** One transaction, in its own database transaction, re-checked under its locks. */
	@Transactional()
	private async handle(id: string, now: Date): Promise<Outcome> {
		const seen = await this.transactions.findById(id);
		if (!seen) return null;
		await this.transactions.lockListing(seen.listingId);
		const tx = await this.transactions.lockById(id);
		if (!tx || (tx.status !== 'PROPOSED' && tx.status !== 'AGREED')) return null;
		const { agreed, pending } = currentArrangements(
			await this.arrangements.findByTransactions([tx.id])
		);

		if (tx.status === 'AGREED' && agreed && agreed.scheduledAt < agreedOverdueBefore(now)) {
			await this.cancelBySystem(tx, CANCEL_REASONS.overdueAgreed, true);
			return 'agreedCanceled';
		}
		if (!pending || pending.scheduledAt >= now) return null;
		if (tx.status === 'PROPOSED') {
			await this.cancelBySystem(tx, CANCEL_REASONS.expiredProposal, false);
			return 'proposalsCanceled';
		}
		await this.arrangements.decide(pending.id, 'CANCELED', now);
		await this.transactions.update(tx.id, {});
		await this.messages.postSystemMessage(tx.conversationId, SYSTEM_MESSAGES.changeExpired);
		await this.events.publish('exchange.expired', {
			transactionId: tx.id,
			conversationId: tx.conversationId,
			arrangementId: pending.id,
			participantIds: [tx.providerId, tx.receiverId]
		});
		return 'changesExpired';
	}

	private cancelBySystem(
		tx: TransactionRecord,
		reason: string,
		release: boolean
	): Promise<TransactionRecord> {
		return this.cancellations.cancel(tx, {
			action: 'systemCancel',
			actor: SYSTEM,
			reason,
			releaseListing: release,
			message: (released) => (released ? reason + SYSTEM_MESSAGES.listingAvailableAgain : reason),
			notifyUserIds: [tx.providerId, tx.receiverId]
		});
	}
}
