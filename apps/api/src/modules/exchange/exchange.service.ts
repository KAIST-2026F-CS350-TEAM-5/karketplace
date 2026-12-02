/**
 * Exchange use cases behind the routes: propose (start or change), accept, reject, withdraw,
 * cancel, confirm completion. Each is one `@Transactional()` method that locks the listing row and
 * then the transaction row (the order every exchange writer and the listing removal use), re-reads
 * under the locks, decides through `exchange.policy.ts`, bumps `Transaction.version`, posts the
 * system message and publishes its event (delivered after commit).
 */
import { Injectable } from '@nestjs/common';
import type { ProposalBody, TransactionDetail } from '@karketplace/contracts';
import { AuditLogService } from '../../common/audit/audit-log.service.js';
import type { Principal } from '../../common/auth/auth.decorators.js';
import { AppError, conflict, notFound, validation } from '../../common/errors/app-error.js';
import { EventBus } from '../../common/events/event-bus.js';
import { Transactional } from '../../common/persistence/transactional.js';
import { ConversationQueryService } from '../conversations/conversation-query.service.js';
import { LOCK_MESSAGES } from '../conversations/conversation.policy.js';
import { MessageService } from '../conversations/message.service.js';
import { ListingsService } from '../listings/listings.service.js';
import { ListingStateService } from '../listings/listing-state.service.js';
import { RestrictionPolicy } from '../users/restriction-policy.service.js';
import { ExchangeCancellations } from './exchange-cancellations.js';
import { ExchangeQueryService } from './exchange-query.service.js';
import {
	CANCEL_REASONS,
	cancelCheck,
	completionWindowOpen,
	confirmationOf,
	confirmCheck,
	decideArrangement,
	decideTransaction,
	EXCHANGE_MESSAGES,
	otherParty,
	pendingProposalCheck,
	reviseCheck,
	statusesMovedBy,
	SYSTEM_MESSAGES,
	type Check,
	type Verdict
} from './exchange.policy.js';
import { currentArrangements } from './exchange.views.js';
import {
	ArrangementRepository,
	TransactionRepository,
	type ArrangementRecord,
	type TransactionRecord
} from './transaction.repository.js';
import { isUniqueViolation } from '../../common/persistence/unique-violation.js';

@Injectable()
export class ExchangeService {
	constructor(
		private readonly transactions: TransactionRepository,
		private readonly arrangements: ArrangementRepository,
		private readonly query: ExchangeQueryService,
		private readonly cancellations: ExchangeCancellations,
		private readonly conversationQuery: ConversationQueryService,
		private readonly messages: MessageService,
		private readonly listingQuery: ListingsService,
		private readonly listingState: ListingStateService,
		private readonly restrictions: RestrictionPolicy,
		private readonly events: EventBus,
		private readonly audit: AuditLogService
	) {}

	/**
	 * `proposeExchange`: start an exchange in a listing conversation, or propose a change to its
	 * active one. Earlier PROPOSED arrangements of that transaction are replaced (SUPERSEDED); an
	 * ACCEPTED one stays in force until a change is accepted.
	 */
	@Transactional()
	async propose(
		me: Principal,
		conversationId: string,
		input: ProposalBody
	): Promise<TransactionDetail> {
		const conversation = await this.conversationQuery.assertParticipant(conversationId, me.id);
		if (!conversation.listingId) throw validation(EXCHANGE_MESSAGES.requestConversation);
		await this.restrictions.assertAllowed(me.id, 'TRANSACT');
		await this.transactions.lockListing(conversation.listingId);
		const lock = await this.conversationQuery.lockFor(conversation, me.id);
		if (lock) throw conflict(LOCK_MESSAGES[lock]);

		const now = new Date();
		const scheduledAt = new Date(input.scheduledAt);
		if (scheduledAt <= now) {
			throw validation('Check the proposal details.', {
				scheduledAt: 'Choose a time in the future.'
			});
		}
		const active = await this.transactions.findActiveByConversation(conversation.id);
		let tx: TransactionRecord;
		let supersedesId: string | null = null;
		if (!active) {
			const listing = await this.listingQuery.getOrFail(conversation.listingId);
			if (listing.status !== 'AVAILABLE') {
				throw conflict(EXCHANGE_MESSAGES.listingNotAvailableForNew);
			}
			tx = await this.transactions.create({
				conversationId: conversation.id,
				listingId: listing.id,
				providerId: listing.ownerId,
				receiverId: conversation.counterpartId,
				now
			});
		} else {
			const locked = (await this.transactions.lockById(active.id))!;
			ensure(decideTransaction('revise', locked, { userId: me.id }));
			ensure(reviseCheck(locked));
			const existing = await this.arrangements.findByTransactions([locked.id]);
			supersedesId = currentArrangements(existing).agreed?.id ?? null;
			await this.arrangements.decideAll(locked.id, statusesMovedBy('replace'), 'SUPERSEDED', now);
			tx = await this.transactions.update(locked.id, {});
		}

		const isChange = tx.status === 'AGREED';
		const arrangement = await this.arrangements.create({
			transactionId: tx.id,
			proposedById: me.id,
			scheduledAt,
			location: input.location,
			note: input.note ?? null,
			supersedesId,
			now
		});
		await this.messages.postSystemMessage(
			tx.conversationId,
			SYSTEM_MESSAGES.proposed(me.displayName, isChange),
			me.id
		);
		await this.events.publish('exchange.proposed', {
			transactionId: tx.id,
			conversationId: tx.conversationId,
			arrangementId: arrangement.id,
			proposerId: me.id,
			recipientId: otherParty(tx, me.id),
			isChange
		});
		return this.query.detail(tx, me.id);
	}

	/**
	 * `acceptProposal`. A first proposal: the transaction becomes AGREED, the listing RESERVED, and
	 * the listing's other open transactions are canceled, all in this database transaction (the
	 * partial unique index on AGREED per listing is the last guard). A change: the previous
	 * ACCEPTED arrangement is SUPERSEDED.
	 */
	@Transactional()
	async accept(me: Principal, arrangementId: string): Promise<TransactionDetail> {
		const { tx, arrangement } = await this.lockPending(me, arrangementId);
		ensure(decideArrangement('accept', arrangement, tx, { userId: me.id }));
		await this.restrictions.assertAllowed(me.id, 'TRANSACT');

		const now = new Date();
		if (arrangement.scheduledAt <= now) {
			throw conflict('The proposed meeting time has already passed.');
		}
		const isChange = tx.status === 'AGREED';
		let updated: TransactionRecord;
		if (!isChange) {
			ensure(decideTransaction('agree', tx, { userId: me.id }, arrangement.proposedById));
			const listing = await this.listingQuery.getOrFail(tx.listingId);
			if (listing.status !== 'AVAILABLE') {
				throw conflict(EXCHANGE_MESSAGES.listingNotAvailableForAccept);
			}
			if (await this.transactions.existsAgreed(tx.listingId)) {
				throw conflict(EXCHANGE_MESSAGES.anotherReserved);
			}
			try {
				updated = await this.transactions.update(tx.id, { status: 'AGREED', agreedAt: now });
			} catch (error) {
				if (isUniqueViolation(error)) throw conflict(EXCHANGE_MESSAGES.anotherReserved);
				throw error;
			}
			await this.listingState.reserve(tx.listingId);
			await this.audit.record({
				action: 'transaction.reserved',
				actorId: me.id,
				targetType: 'Transaction',
				targetId: tx.id,
				metadata: { listingId: tx.listingId }
			});
			await this.cancellations.cancelOpenOfListing(
				tx.listingId,
				CANCEL_REASONS.reservedElsewhere,
				['PROPOSED'],
				tx.id
			);
		} else {
			ensure(decideTransaction('revise', tx, { userId: me.id }));
			ensure(reviseCheck(tx));
			await this.arrangements.decideAll(tx.id, statusesMovedBy('supersede'), 'SUPERSEDED', now);
			updated = await this.transactions.update(tx.id, {});
		}
		await this.arrangements.decide(arrangement.id, 'ACCEPTED', now);

		await this.messages.postSystemMessage(
			tx.conversationId,
			SYSTEM_MESSAGES.accepted(me.displayName, isChange)
		);
		await this.events.publish('exchange.accepted', {
			transactionId: tx.id,
			conversationId: tx.conversationId,
			arrangementId: arrangement.id,
			listingId: tx.listingId,
			acceptedById: me.id,
			participantIds: [tx.providerId, tx.receiverId],
			isChange
		});
		return this.query.detail(updated, me.id);
	}

	/**
	 * `rejectProposal`: the arrangement REJECTED; a first proposal also cancels the transaction
	 * (`canceledBy` = actor); on an AGREED transaction the agreement stays. No restriction guard.
	 */
	@Transactional()
	async reject(me: Principal, arrangementId: string): Promise<TransactionDetail> {
		const { tx, arrangement } = await this.lockPending(me, arrangementId);
		ensure(decideArrangement('reject', arrangement, tx, { userId: me.id }));
		const now = new Date();
		const isChange = tx.status === 'AGREED';
		await this.arrangements.decide(arrangement.id, 'REJECTED', now);
		const updated = isChange
			? await this.transactions.update(tx.id, {})
			: await this.cancellations.cancel(tx, {
					action: 'decline',
					actor: { userId: me.id },
					proposedById: arrangement.proposedById,
					reason: null,
					releaseListing: false,
					message: null,
					notifyUserIds: null
				});
		await this.messages.postSystemMessage(
			tx.conversationId,
			SYSTEM_MESSAGES.declined(me.displayName, isChange)
		);
		await this.events.publish('exchange.rejected', {
			transactionId: tx.id,
			conversationId: tx.conversationId,
			arrangementId: arrangement.id,
			rejectedById: me.id,
			proposerId: arrangement.proposedById,
			transactionCanceled: !isChange
		});
		return this.query.detail(updated, me.id);
	}

	/** `withdrawProposal`: the proposer takes it back; a first proposal also cancels the transaction. */
	@Transactional()
	async withdraw(me: Principal, arrangementId: string): Promise<TransactionDetail> {
		const { tx, arrangement } = await this.lockPending(me, arrangementId);
		ensure(decideArrangement('withdraw', arrangement, tx, { userId: me.id }));
		const now = new Date();
		const isChange = tx.status === 'AGREED';
		await this.arrangements.decide(arrangement.id, 'CANCELED', now);
		const updated = isChange
			? await this.transactions.update(tx.id, {})
			: await this.cancellations.cancel(tx, {
					action: 'withdraw',
					actor: { userId: me.id },
					proposedById: arrangement.proposedById,
					reason: null,
					releaseListing: false,
					message: null,
					notifyUserIds: null
				});
		await this.messages.postSystemMessage(
			tx.conversationId,
			SYSTEM_MESSAGES.withdrew(me.displayName),
			me.id
		);
		await this.events.publish('exchange.withdrawn', {
			transactionId: tx.id,
			conversationId: tx.conversationId,
			arrangementId: arrangement.id,
			withdrawnById: me.id,
			participantIds: [tx.providerId, tx.receiverId],
			transactionCanceled: !isChange
		});
		return this.query.detail(updated, me.id);
	}

	/** `cancelTransaction`: by either participant, even after one confirmation; no guard. */
	@Transactional()
	async cancel(me: Principal, transactionId: string): Promise<TransactionDetail> {
		const tx = await this.lockTransaction(me, transactionId);
		ensure(cancelCheck(tx));
		const updated = await this.cancellations.cancel(tx, {
			action: 'cancel',
			actor: { userId: me.id },
			reason: null,
			releaseListing: true,
			message: (released) => SYSTEM_MESSAGES.canceled(me.displayName, released),
			notifyUserIds: [otherParty(tx, me.id)]
		});
		return this.query.detail(updated, me.id);
	}

	/**
	 * `confirmCompletion`: idempotent for the actor's own confirmation. The first confirmation
	 * cancels any pending change proposal (the arrangement is frozen from now on); the second
	 * completes the transaction and the listing.
	 */
	@Transactional()
	async confirm(me: Principal, transactionId: string): Promise<TransactionDetail> {
		const tx = await this.lockTransaction(me, transactionId);
		const check = confirmCheck(tx, me.id);
		if (check.ok === 'noop') return this.query.detail(tx, me.id);
		ensure(check);
		await this.restrictions.assertAllowed(me.id, 'TRANSACT');

		const now = new Date();
		const { agreed } = currentArrangements(await this.arrangements.findByTransactions([tx.id]));
		if (!agreed) throw conflict('This exchange has no accepted meeting.');
		if (!completionWindowOpen(agreed.scheduledAt, now)) {
			throw conflict('This reservation has expired.');
		}
		const next = confirmationOf(tx, me.id, now);
		const other = otherParty(tx, me.id);
		await this.arrangements.decideAll(tx.id, ['PROPOSED'], 'CANCELED', now);
		let updated: TransactionRecord;
		if (next.both) {
			const verdict = ensure(decideTransaction('complete', tx, { userId: me.id }));
			updated = await this.transactions.update(tx.id, {
				status: verdict,
				providerConfirmedAt: next.providerConfirmedAt,
				receiverConfirmedAt: next.receiverConfirmedAt,
				completedAt: now
			});
			await this.listingState.complete(tx.listingId);
			await this.audit.record({
				action: 'transaction.completed',
				actorId: me.id,
				targetType: 'Transaction',
				targetId: tx.id,
				metadata: { listingId: tx.listingId }
			});
			await this.messages.postSystemMessage(tx.conversationId, SYSTEM_MESSAGES.completed);
			await this.events.publish('transaction.completed', {
				transactionId: tx.id,
				conversationId: tx.conversationId,
				listingId: tx.listingId,
				participantIds: [tx.providerId, tx.receiverId]
			});
		} else {
			ensure(decideTransaction('confirm', tx, { userId: me.id }));
			updated = await this.transactions.update(tx.id, {
				providerConfirmedAt: next.providerConfirmedAt,
				receiverConfirmedAt: next.receiverConfirmedAt
			});
			await this.messages.postSystemMessage(
				tx.conversationId,
				SYSTEM_MESSAGES.confirmed(me.displayName)
			);
			await this.events.publish('transaction.completionConfirmed', {
				transactionId: tx.id,
				conversationId: tx.conversationId,
				confirmerId: me.id,
				otherId: other
			});
		}
		return this.query.detail(updated, me.id);
	}

	/* ---------- locking ---------- */

	/** NOT_FOUND checks, then the listing and transaction row locks, re-read. */
	private async lockTransaction(me: Principal, transactionId: string): Promise<TransactionRecord> {
		const seen = await this.query.getForParticipant(transactionId, me.id);
		await this.transactions.lockListing(seen.listingId);
		return (await this.transactions.lockById(seen.id))!;
	}

	/** The pending-proposal checks shared by accept / reject / withdraw, under the locks. */
	private async lockPending(
		me: Principal,
		arrangementId: string
	): Promise<{ tx: TransactionRecord; arrangement: ArrangementRecord }> {
		const seen = await this.arrangements.findById(arrangementId);
		if (!seen) throw notFound(EXCHANGE_MESSAGES.proposalNotFound);
		const tx = await this.lockTransaction(me, seen.transactionId);
		const arrangement = (await this.arrangements.findById(seen.id))!;
		ensure(pendingProposalCheck(arrangement, tx));
		return { tx, arrangement };
	}
}

/** Throw the verdict's error; return the target status when it is a transition verdict. */
function ensure<T>(verdict: Verdict<T>): T;
function ensure(verdict: Check): void;
function ensure<T>(verdict: Verdict<T> | Check): T | void {
	if (!verdict.ok) throw new AppError(verdict.code, verdict.message);
	if ('to' in verdict) return verdict.to;
}
