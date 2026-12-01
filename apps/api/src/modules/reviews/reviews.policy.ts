/**
 * Review rules, pure (no I/O).
 *
 *   action   by                                   when
 *   create   a participant of the transaction     transaction COMPLETED, no review by them yet
 *                                                 (a soft-deleted one counts: no edit-by-recreate)
 *   delete   the reviewer                         review not deleted
 *   purge    system                               soft-deleted more than 7 days ago
 *
 * The reviewee is the other participant; `revieweeRole` is SELLER when the reviewee is the
 * provider (listing owner), else BUYER.
 */
import type { RatingSummary, ReviewRole, TransactionStatus } from '@karketplace/contracts';

export const REVIEW_PURGE_AFTER_MS = 7 * 24 * 60 * 60 * 1000;

export function purgeCutoff(now: Date): Date {
	return new Date(now.getTime() - REVIEW_PURGE_AFTER_MS);
}

export interface ReviewedTransaction {
	status: TransactionStatus;
	providerId: string;
	receiverId: string;
}

/** After the participant check (NOT_FOUND), before the restriction guard. */
export function createDecision(
	tx: ReviewedTransaction
): { ok: true } | { ok: false; code: 'FORBIDDEN'; message: string } {
	if (tx.status !== 'COMPLETED') {
		return { ok: false, code: 'FORBIDDEN', message: REVIEW_MESSAGES.notCompleted };
	}
	return { ok: true };
}

export function revieweeOf(
	tx: ReviewedTransaction,
	reviewerId: string
): { revieweeId: string; revieweeRole: ReviewRole } {
	const revieweeId = tx.providerId === reviewerId ? tx.receiverId : tx.providerId;
	return { revieweeId, revieweeRole: revieweeId === tx.providerId ? 'SELLER' : 'BUYER' };
}

/** Average rounded to one decimal, `null` with no reviews. */
export function ratingSummary(sum: number, count: number): RatingSummary {
	return { average: count === 0 ? null : Math.round((sum / count) * 10) / 10, count };
}

export const REVIEW_MESSAGES = {
	notCompleted: 'You can review only after both participants confirm completion.',
	alreadyReviewed: 'You already reviewed this exchange.',
	notFound: 'This review does not exist.',
	notReviewer: 'You can delete only your own reviews.',
	accountGone: 'This account no longer exists.',
	profileNotFound: 'This profile does not exist.'
} as const;
