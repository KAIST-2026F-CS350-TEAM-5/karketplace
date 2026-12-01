/**
 * The exchange module's implementations of the two ports other modules call without importing
 * exchange: `ListingLifecycleHooks` (listings) and `ConversationExchangeView` (conversations).
 * Both bind themselves at start-up.
 */
import { Injectable, type OnModuleInit } from '@nestjs/common';
import type { TransactionDetail } from '@karketplace/contracts';
import { Transactional } from '../../common/persistence/transactional.js';
import {
	ConversationExchange,
	ConversationExchangeView,
	type ReservationHolder
} from '../conversations/conversation-exchange.port.js';
import {
	ListingLifecycle,
	ListingLifecycleHooks,
	type ListingRemovalCause
} from '../listings/listing-lifecycle.hooks.js';
import type { ListingRecord } from '../listings/listing.repository.js';
import { ExchangeCancellations } from './exchange-cancellations.js';
import { ExchangeQueryService } from './exchange-query.service.js';
import { CANCEL_REASONS } from './exchange.policy.js';
import { TransactionRepository } from './transaction.repository.js';

/**
 * Runs inside the listing's `@Transactional()` write, after the listing row changed (so the
 * listing row is already locked: the same lock order as every exchange write).
 */
@Injectable()
export class ExchangeListingHooks extends ListingLifecycleHooks implements OnModuleInit {
	constructor(
		private readonly lifecycle: ListingLifecycle,
		private readonly transactions: TransactionRepository,
		private readonly cancellations: ExchangeCancellations
	) {
		super();
	}

	onModuleInit(): void {
		this.lifecycle.bind(this);
	}

	/** Cancel PROPOSED and AGREED transactions; no release (the listing stays REMOVED). */
	@Transactional()
	async onListingRemoved(listing: ListingRecord, cause: ListingRemovalCause): Promise<void> {
		await this.cancellations.cancelOpenOfListing(
			listing.id,
			cause === 'ADMIN' ? CANCEL_REASONS.removedByAdmin : CANCEL_REASONS.removedByOwner,
			['PROPOSED', 'AGREED']
		);
	}

	hasAgreedTransaction(listingId: string): Promise<boolean> {
		return this.transactions.existsAgreed(listingId);
	}

	/** External Completion: cancel PROPOSED transactions (an AGREED one blocks it beforehand). */
	@Transactional()
	async onListingCompletedExternally(listing: ListingRecord): Promise<void> {
		await this.cancellations.cancelOpenOfListing(listing.id, CANCEL_REASONS.completedExternally, [
			'PROPOSED'
		]);
	}
}

@Injectable()
export class ExchangeConversationView extends ConversationExchangeView implements OnModuleInit {
	constructor(
		private readonly registry: ConversationExchange,
		private readonly transactions: TransactionRepository,
		private readonly query: ExchangeQueryService
	) {
		super();
	}

	onModuleInit(): void {
		this.registry.bind(this);
	}

	/** One query: the AGREED transaction of each listing. */
	async reservationHolders(listingIds: readonly string[]): Promise<Map<string, ReservationHolder>> {
		const agreed = await this.transactions.findAgreedByListings(listingIds);
		return new Map(
			[...agreed].map(([listingId, tx]) => [
				listingId,
				{ providerId: tx.providerId, receiverId: tx.receiverId }
			])
		);
	}

	/** The conversation's active transaction, else its latest; `null` if it never had one. */
	async latestTransactionDetail(
		conversationId: string,
		viewerId: string
	): Promise<TransactionDetail | null> {
		const tx =
			(await this.transactions.findActiveByConversation(conversationId)) ??
			(await this.transactions.findLatestByConversation(conversationId));
		if (!tx || (tx.providerId !== viewerId && tx.receiverId !== viewerId)) return null;
		return this.query.detail(tx, viewerId);
	}
}
