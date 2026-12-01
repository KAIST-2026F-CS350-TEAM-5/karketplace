/**
 * Repository port for reviews. Records are the generated Prisma rows; reads for views come with the
 * reviewed listing's title (`ReviewWithTitle`), loaded in the same query.
 */
import type { ReviewRole } from '@karketplace/contracts';
import type { Page } from '../../common/persistence/pagination.js';
import type { Review } from '../../generated/prisma/client.js';

export type ReviewRecord = Review;
export type ReviewWithTitle = ReviewRecord & { listingTitle: string };

export interface NewReview {
	transactionId: string;
	reviewerId: string;
	revieweeId: string;
	revieweeRole: ReviewRole;
	rating: number;
	comment: string | null;
}

export interface RatingTotals {
	role: ReviewRole;
	sum: number;
	count: number;
}

export abstract class ReviewRepository {
	/** Non-deleted review by id. */
	abstract findLive(id: string): Promise<ReviewRecord | null>;
	abstract findWithTitle(id: string): Promise<ReviewWithTitle | null>;
	/** Throws the database's unique violation on a second review by the same reviewer. */
	abstract create(input: NewReview): Promise<ReviewRecord>;
	abstract softDelete(id: string, at: Date): Promise<void>;
	/** Non-deleted reviews about the user: `createdAt` desc, `id` keyset page. */
	abstract pageForReviewee(
		revieweeId: string,
		limit: number,
		cursor: string | undefined
	): Promise<Page<ReviewWithTitle>>;
	/** Non-deleted reviews of the transactions, `createdAt` asc. */
	abstract findByTransactions(transactionIds: readonly string[]): Promise<ReviewWithTitle[]>;
	/** Transaction ids among these the reviewer has reviewed, including purged reviews. */
	abstract reviewedBy(reviewerId: string, transactionIds: readonly string[]): Promise<Set<string>>;
	/** Sum and count of non-deleted ratings about the user, per role. */
	abstract ratingTotals(revieweeId: string): Promise<RatingTotals[]>;
	/** Hard-delete reviews soft-deleted before `before`; the count. */
	abstract purgeDeletedBefore(before: Date): Promise<number>;
}
