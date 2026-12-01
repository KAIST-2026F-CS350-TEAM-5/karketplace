/**
 * Reviews: create (once per participant per COMPLETED transaction), soft delete, list about a user,
 * and the 7-day purge for the jobs module:
 *
 *   const purged = await this.reviews.purgeDeleted();   // soft-deleted more than 7 days ago
 */
import { Injectable, Logger } from '@nestjs/common';
import type { Page } from '../../common/persistence/pagination.js';
import type { Review, ReviewBody } from '@karketplace/contracts';
import type { Principal } from '../../common/auth/auth.decorators.js';
import { AppError, conflict, forbidden, notFound } from '../../common/errors/app-error.js';
import { EventBus } from '../../common/events/event-bus.js';
import { Transactional } from '../../common/persistence/transactional.js';
import { ExchangeQueryService } from '../exchange/exchange-query.service.js';
import { isUniqueViolation } from '../../common/persistence/unique-violation.js';
import { RestrictionPolicy } from '../users/restriction-policy.service.js';
import { UsersService } from '../users/users.service.js';
import { ReviewRepository, type ReviewWithTitle } from './review.repository.js';
import { createDecision, purgeCutoff, REVIEW_MESSAGES, revieweeOf } from './reviews.policy.js';
import { peopleOf, toReviewView } from './reviews.views.js';

@Injectable()
export class ReviewsService {
	private readonly logger = new Logger('Reviews');

	constructor(
		private readonly reviews: ReviewRepository,
		private readonly exchangeQuery: ExchangeQueryService,
		private readonly users: UsersService,
		private readonly restrictions: RestrictionPolicy,
		private readonly events: EventBus
	) {}

	/** `createReview`, checks in the route comment's order. */
	@Transactional()
	async create(me: Principal, transactionId: string, input: ReviewBody): Promise<Review> {
		const tx = await this.exchangeQuery.getForParticipant(transactionId, me.id);
		const verdict = createDecision(tx);
		if (!verdict.ok) throw new AppError(verdict.code, verdict.message);
		await this.restrictions.assertAllowed(me.id, 'REVIEW_OR_REPORT');
		if ((await this.reviews.reviewedBy(me.id, [tx.id])).has(tx.id)) {
			throw conflict(REVIEW_MESSAGES.alreadyReviewed);
		}
		const { revieweeId, revieweeRole } = revieweeOf(tx, me.id);
		let created;
		try {
			created = await this.reviews.create({
				transactionId: tx.id,
				reviewerId: me.id,
				revieweeId,
				revieweeRole,
				rating: input.rating,
				comment: input.comment ?? null
			});
		} catch (error) {
			if (isUniqueViolation(error)) throw conflict(REVIEW_MESSAGES.alreadyReviewed);
			throw error;
		}
		await this.events.publish('review.created', {
			reviewId: created.id,
			transactionId: tx.id,
			reviewerId: me.id,
			revieweeId
		});
		const [view] = await this.views([(await this.reviews.findWithTitle(created.id))!]);
		return view!;
	}

	/** `deleteReview`: soft delete by the reviewer; it stops showing and counting at once. */
	@Transactional()
	async delete(me: Principal, reviewId: string): Promise<void> {
		const review = await this.reviews.findLive(reviewId);
		if (!review) throw notFound(REVIEW_MESSAGES.notFound);
		if (review.reviewerId !== me.id) throw forbidden(REVIEW_MESSAGES.notReviewer);
		await this.reviews.softDelete(review.id, new Date());
	}

	/** `listUserReviews`: non-deleted reviews about the user, newest first; unknown user → empty. */
	async listAbout(
		userId: string,
		limit: number,
		cursor: string | undefined
	): Promise<Page<Review>> {
		const page = await this.reviews.pageForReviewee(userId, limit, cursor);
		return { items: await this.views(page.items), nextCursor: page.nextCursor };
	}

	/** Jobs: hard-delete reviews soft-deleted before `olderThan` (default: 7 days before now). */
	@Transactional()
	async purgeDeleted(olderThan: Date = purgeCutoff(new Date())): Promise<number> {
		const count = await this.reviews.purgeDeletedBefore(olderThan);
		if (count > 0) this.logger.log(`Purged ${count} deleted reviews`);
		return count;
	}

	/** Contract views (one summaries query). */
	async views(rows: readonly ReviewWithTitle[]): Promise<Review[]> {
		if (rows.length === 0) return [];
		const people = await this.users.summaries(peopleOf(rows));
		return rows.map((r) => toReviewView(r, people));
	}
}
