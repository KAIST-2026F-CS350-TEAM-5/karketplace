/**
 * Repository ports for transactions and their exchange arrangements. Records are the generated
 * Prisma rows. Writers take the row locks first (`lockListing`, then `lockById`): every exchange
 * write locks the listing row before any transaction row, the same order a listing removal uses
 * (listing update, then the lifecycle hook), so two writers never deadlock or interleave.
 */
import type { ArrangementStatus, TransactionStatus } from '@karketplace/contracts';
import type { ExchangeArrangement, Transaction } from '../../generated/prisma/client.js';

export type TransactionRecord = Transaction;
export type ArrangementRecord = ExchangeArrangement;

export interface NewTransaction {
	conversationId: string;
	listingId: string;
	providerId: string;
	receiverId: string;
	now: Date;
}

/** Columns a write may change; `version` (+ 1) and `updatedAt` are always bumped. */
export interface TransactionChange {
	status?: TransactionStatus;
	agreedAt?: Date;
	providerConfirmedAt?: Date | null;
	receiverConfirmedAt?: Date | null;
	completedAt?: Date;
	canceledAt?: Date;
	canceledById?: string | null;
	cancelReason?: string | null;
}

export abstract class TransactionRepository {
	/** `SELECT … FOR UPDATE` on the listing row (held until the transaction ends). */
	abstract lockListing(listingId: string): Promise<void>;
	/** The transaction under a row lock, or `null`. Call `lockListing` for its listing first. */
	abstract lockById(id: string): Promise<TransactionRecord | null>;
	abstract findById(id: string): Promise<TransactionRecord | null>;
	abstract findManyByIds(ids: readonly string[]): Promise<TransactionRecord[]>;
	/** The conversation's PROPOSED or AGREED transaction, if any (at most one). */
	abstract findActiveByConversation(conversationId: string): Promise<TransactionRecord | null>;
	/** The conversation's most recent transaction, any status. */
	abstract findLatestByConversation(conversationId: string): Promise<TransactionRecord | null>;
	/** The listing's transactions in these statuses, `createdAt` asc. */
	abstract findByListing(
		listingId: string,
		statuses?: readonly TransactionStatus[]
	): Promise<TransactionRecord[]>;
	/** Transactions where the user is provider or receiver, `updatedAt` desc. */
	abstract findByUser(userId: string): Promise<TransactionRecord[]>;
	/** The AGREED transaction per listing id (one query); listings without one are absent. */
	abstract findAgreedByListings(
		listingIds: readonly string[]
	): Promise<Map<string, TransactionRecord>>;
	abstract existsAgreed(listingId: string): Promise<boolean>;
	abstract create(input: NewTransaction): Promise<TransactionRecord>;
	/** Apply `change`, version + 1. Throws the database's unique violation as it is. */
	abstract update(id: string, change: TransactionChange): Promise<TransactionRecord>;
	/**
	 * Overdue job candidates: AGREED transactions whose ACCEPTED arrangement is scheduled before
	 * `scheduledBefore`, and active transactions with a PROPOSED arrangement scheduled before
	 * `proposedBefore`. Ids only; the job re-checks each under its locks.
	 */
	abstract findOverdueIds(input: {
		scheduledBefore: Date;
		proposedBefore: Date;
	}): Promise<{ agreed: string[]; proposals: string[] }>;
}

export interface NewArrangement {
	transactionId: string;
	proposedById: string;
	scheduledAt: Date;
	location: string;
	note: string | null;
	supersedesId: string | null;
	now: Date;
}

export abstract class ArrangementRepository {
	abstract findById(id: string): Promise<ArrangementRecord | null>;
	/** Every arrangement of the transactions, `createdAt` asc. */
	abstract findByTransactions(transactionIds: readonly string[]): Promise<ArrangementRecord[]>;
	abstract create(input: NewArrangement): Promise<ArrangementRecord>;
	/** Set one arrangement's status and `decidedAt`. */
	abstract decide(
		id: string,
		status: ArrangementStatus,
		decidedAt: Date
	): Promise<ArrangementRecord>;
	/** Move every arrangement of the transaction in `from` to `to` with `decidedAt`; the count. */
	abstract decideAll(
		transactionId: string,
		from: readonly ArrangementStatus[],
		to: ArrangementStatus,
		decidedAt: Date
	): Promise<number>;
}
