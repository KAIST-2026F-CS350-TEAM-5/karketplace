/**
 * The exchange module's read face, exported for other modules (reviews, moderation, jobs) and
 * used by its own controllers. Reads join the caller's transaction when there is one.
 *
 *   const tx = await this.exchangeQuery.getForParticipant(id, me.id);  // NOT_FOUND otherwise
 *   const mine = await this.exchangeQuery.transactionsOfUser(userId);  // records, no locations
 *
 * Records (`TransactionRecord`) carry no meeting location. Views with locations
 * (`TransactionDetail`) are built only for the transaction's two participants.
 */
import { Injectable } from '@nestjs/common';
import type { TransactionDetail, TransactionSummary } from '@karketplace/contracts';
import { notFound } from '../../common/errors/app-error.js';
import { ListingsService } from '../listings/listings.service.js';
import { RestrictionPolicy } from '../users/restriction-policy.service.js';
import { UsersService } from '../users/users.service.js';
import { ExchangeReviews } from './exchange-reviews.port.js';
import {
	completionWindowOpen,
	confirmCheck,
	EXCHANGE_MESSAGES,
	isParty
} from './exchange.policy.js';
import {
	currentArrangements,
	listingOf,
	toTransactionDetail,
	toTransactionSummary
} from './exchange.views.js';
import {
	ArrangementRepository,
	TransactionRepository,
	type ArrangementRecord,
	type TransactionRecord
} from './transaction.repository.js';

@Injectable()
export class ExchangeQueryService {
	constructor(
		private readonly transactions: TransactionRepository,
		private readonly arrangements: ArrangementRepository,
		private readonly listingQuery: ListingsService,
		private readonly users: UsersService,
		private readonly reviews: ExchangeReviews,
		private readonly restrictions: RestrictionPolicy
	) {}

	/* ---------- records for other modules ---------- */

	findById(id: string): Promise<TransactionRecord | null> {
		return this.transactions.findById(id);
	}

	/**
	 * The transaction if `userId` is its provider or receiver, else NOT_FOUND "This exchange does
	 * not exist or you are not a participant." (same answer as missing).
	 */
	async getForParticipant(id: string, userId: string): Promise<TransactionRecord> {
		const tx = await this.transactions.findById(id);
		if (!tx || !isParty(tx, userId)) throw notFound(EXCHANGE_MESSAGES.transactionNotFound);
		return tx;
	}

	/** Every transaction of the user (provider or receiver), `updatedAt` desc. */
	transactionsOfUser(userId: string): Promise<TransactionRecord[]> {
		return this.transactions.findByUser(userId);
	}

	/** Every transaction of the listing, `createdAt` asc (optionally only these statuses). */
	transactionsOfListing(
		listingId: string,
		statuses?: readonly TransactionRecord['status'][]
	): Promise<TransactionRecord[]> {
		return this.transactions.findByListing(listingId, statuses);
	}

	/* ---------- views ---------- */

	/** `getTransaction`: participant only. */
	async detailFor(id: string, viewerId: string): Promise<TransactionDetail> {
		return this.detail(await this.getForParticipant(id, viewerId), viewerId);
	}

	/** The contract view (locations included): call only for a participant viewer. */
	async detail(tx: TransactionRecord, viewerId: string): Promise<TransactionDetail> {
		const [arrangements, listings, people, reviews] = await Promise.all([
			this.arrangements.findByTransactions([tx.id]),
			this.listingQuery.snippets([tx.listingId]),
			this.users.summaries([tx.providerId, tx.receiverId]),
			this.reviews.view.reviewsOf([tx.id])
		]);
		const { agreed } = currentArrangements(arrangements);
		const canConfirmCompletion =
			confirmCheck(tx, viewerId).ok === true &&
			agreed !== null &&
			completionWindowOpen(agreed.scheduledAt, new Date()) &&
			!(await this.restrictions.isBlocked(viewerId, 'TRANSACT'));
		return toTransactionDetail(tx, {
			arrangements,
			listing: listingOf(tx, listings),
			people,
			reviews: reviews.get(tx.id) ?? [],
			canConfirmCompletion
		});
	}

	/** My activity: the user's transactions as summaries, `updatedAt` desc. Batched. */
	async summariesFor(userId: string): Promise<TransactionSummary[]> {
		const rows = await this.transactions.findByUser(userId);
		if (rows.length === 0) return [];
		const ids = rows.map((t) => t.id);
		const [arrangements, listings, people, reviewed] = await Promise.all([
			this.arrangements.findByTransactions(ids),
			this.listingQuery.snippets(rows.map((t) => t.listingId)),
			this.users.summaries(rows.flatMap((t) => [t.providerId, t.receiverId])),
			this.reviews.view.reviewedBy(userId, ids)
		]);
		const byTx = groupBy(arrangements);
		return rows.map((tx) =>
			toTransactionSummary(tx, userId, {
				arrangements: byTx.get(tx.id) ?? [],
				listing: listingOf(tx, listings),
				people,
				reviewed: reviewed.has(tx.id),
				reviewsAvailable: this.reviews.isBound
			})
		);
	}
}

function groupBy(rows: readonly ArrangementRecord[]): Map<string, ArrangementRecord[]> {
	const map = new Map<string, ArrangementRecord[]>();
	for (const a of rows) {
		const list = map.get(a.transactionId);
		if (list) list.push(a);
		else map.set(a.transactionId, [a]);
	}
	return map;
}
