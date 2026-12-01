import type { Review, UserSummary } from '@karketplace/contracts';
import type { ReviewWithTitle } from './review.repository.js';

export function toReviewView(r: ReviewWithTitle, people: ReadonlyMap<string, UserSummary>): Review {
	return {
		id: r.id,
		transactionId: r.transactionId,
		reviewer: people.get(r.reviewerId) ?? formerStudent(r.reviewerId),
		reviewee: people.get(r.revieweeId) ?? formerStudent(r.revieweeId),
		revieweeRole: r.revieweeRole,
		rating: r.rating,
		comment: r.comment,
		createdAt: r.createdAt.toISOString(),
		listingTitle: r.listingTitle
	};
}

function formerStudent(id: string): UserSummary {
	return { id, displayName: 'Former student' };
}

/** Every user id the views refer to. */
export function peopleOf(rows: readonly ReviewWithTitle[]): string[] {
	return rows.flatMap((r) => [r.reviewerId, r.revieweeId]);
}
