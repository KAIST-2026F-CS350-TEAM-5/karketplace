/**
 * `getProfile`: the public face of an account. Lives in the reviews module because the ratings
 * are reviews (users ← reviews keeps module imports acyclic). Never returns the email.
 */
import { Injectable } from '@nestjs/common';
import type { PublicProfile } from '@karketplace/contracts';
import { notFound } from '../../common/errors/app-error.js';
import { RestrictionPolicy } from '../users/restriction-policy.service.js';
import { UsersService } from '../users/users.service.js';
import { ReviewRepository } from './review.repository.js';
import { ratingSummary, REVIEW_MESSAGES } from './reviews.policy.js';

@Injectable()
export class ProfilesService {
	constructor(
		private readonly users: UsersService,
		private readonly reviews: ReviewRepository,
		private readonly restrictions: RestrictionPolicy
	) {}

	async profile(userId: string): Promise<PublicProfile> {
		const user = await this.users.findById(userId);
		if (!user) throw notFound(REVIEW_MESSAGES.accountGone);
		if (user.status !== 'ACTIVE') throw notFound(REVIEW_MESSAGES.profileNotFound);
		const [totals, suspended] = await Promise.all([
			this.reviews.ratingTotals(user.id),
			this.restrictions.isSuspended(user.id)
		]);
		const of = (role: 'SELLER' | 'BUYER') => totals.find((t) => t.role === role);
		const seller = of('SELLER');
		const buyer = of('BUYER');
		return {
			id: user.id,
			displayName: user.displayName,
			joinedAt: user.createdAt.toISOString(),
			sellerRating: ratingSummary(seller?.sum ?? 0, seller?.count ?? 0),
			buyerRating: ratingSummary(buyer?.sum ?? 0, buyer?.count ?? 0),
			suspended
		};
	}
}
