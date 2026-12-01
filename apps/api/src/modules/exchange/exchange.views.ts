import type {
	ExchangeArrangement,
	ListingSnippet,
	Review,
	TransactionDetail,
	TransactionSummary,
	UserSummary
} from '@karketplace/contracts';
import { summaryFlags } from './exchange.policy.js';
import type { ArrangementRecord, TransactionRecord } from './transaction.repository.js';

/** Includes the meeting location: build it only for the transaction's two participants. */
export function toArrangementView(a: ArrangementRecord): ExchangeArrangement {
	return {
		id: a.id,
		transactionId: a.transactionId,
		proposedBy: a.proposedById,
		scheduledAt: a.scheduledAt.toISOString(),
		location: a.location,
		note: a.note,
		status: a.status,
		createdAt: a.createdAt.toISOString(),
		decidedAt: a.decidedAt?.toISOString() ?? null
	};
}

export function formerStudent(id: string): UserSummary {
	return { id, displayName: 'Former student' };
}

/** The listing snippet of a transaction; throws if missing (foreign keys forbid it). */
export function listingOf(
	tx: TransactionRecord,
	snippets: ReadonlyMap<string, ListingSnippet>
): ListingSnippet {
	const listing = snippets.get(tx.listingId);
	if (!listing) throw new Error(`Listing ${tx.listingId} of transaction ${tx.id} is missing`);
	return listing;
}

/** The arrangement in force (last ACCEPTED) and the one waiting for an answer (last PROPOSED). */
export function currentArrangements(arrangements: readonly ArrangementRecord[]): {
	agreed: ArrangementRecord | null;
	pending: ArrangementRecord | null;
} {
	return {
		agreed: arrangements.findLast((a) => a.status === 'ACCEPTED') ?? null,
		pending: arrangements.findLast((a) => a.status === 'PROPOSED') ?? null
	};
}

export function toTransactionDetail(
	tx: TransactionRecord,
	parts: {
		arrangements: readonly ArrangementRecord[];
		listing: ListingSnippet;
		people: ReadonlyMap<string, UserSummary>;
		reviews: readonly Review[];
		canConfirmCompletion: boolean;
	}
): TransactionDetail {
	const history = parts.arrangements.map(toArrangementView);
	const { agreed, pending } = currentArrangements(parts.arrangements);
	return {
		id: tx.id,
		conversationId: tx.conversationId,
		listing: parts.listing,
		provider: parts.people.get(tx.providerId) ?? formerStudent(tx.providerId),
		receiver: parts.people.get(tx.receiverId) ?? formerStudent(tx.receiverId),
		status: tx.status,
		agreed: agreed ? toArrangementView(agreed) : null,
		pending: pending ? toArrangementView(pending) : null,
		history,
		providerConfirmedAt: tx.providerConfirmedAt?.toISOString() ?? null,
		receiverConfirmedAt: tx.receiverConfirmedAt?.toISOString() ?? null,
		canConfirmCompletion: parts.canConfirmCompletion,
		completedAt: tx.completedAt?.toISOString() ?? null,
		canceledAt: tx.canceledAt?.toISOString() ?? null,
		canceledBy: tx.canceledById,
		createdAt: tx.createdAt.toISOString(),
		version: tx.version,
		reviews: [...parts.reviews]
	};
}

export function toTransactionSummary(
	tx: TransactionRecord,
	viewerId: string,
	parts: {
		arrangements: readonly ArrangementRecord[];
		listing: ListingSnippet;
		people: ReadonlyMap<string, UserSummary>;
		reviewed: boolean;
		reviewsAvailable: boolean;
	}
): TransactionSummary {
	const myRole = tx.providerId === viewerId ? 'PROVIDER' : 'RECEIVER';
	const counterpartId = myRole === 'PROVIDER' ? tx.receiverId : tx.providerId;
	const { agreed } = currentArrangements(parts.arrangements);
	const flags = summaryFlags(tx, viewerId, parts.reviewed);
	return {
		id: tx.id,
		listing: parts.listing,
		counterpart: parts.people.get(counterpartId) ?? formerStudent(counterpartId),
		myRole,
		status: tx.status,
		agreedAt: agreed?.decidedAt?.toISOString() ?? null,
		scheduledAt: agreed?.scheduledAt.toISOString() ?? null,
		completedAt: tx.completedAt?.toISOString() ?? null,
		updatedAt: tx.updatedAt.toISOString(),
		...flags,
		canReview: parts.reviewsAvailable && flags.canReview
	};
}
