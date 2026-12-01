import { Injectable, type OnModuleInit } from '@nestjs/common';
import type { Review } from '@karketplace/contracts';
import { ExchangeReviews, ExchangeReviewsView } from '../exchange/exchange-reviews.port.js';
import { ReviewRepository } from './review.repository.js';
import { ReviewsService } from './reviews.service.js';

/** Binds the reviews of a transaction into the exchange module's views. */
@Injectable()
export class ReviewsExchangeView extends ExchangeReviewsView implements OnModuleInit {
	constructor(
		private readonly registry: ExchangeReviews,
		private readonly reviews: ReviewRepository,
		private readonly service: ReviewsService
	) {
		super();
	}

	onModuleInit(): void {
		this.registry.bind(this);
	}

	async reviewsOf(transactionIds: readonly string[]): Promise<Map<string, Review[]>> {
		const views = await this.service.views(await this.reviews.findByTransactions(transactionIds));
		const map = new Map<string, Review[]>();
		for (const view of views) {
			const list = map.get(view.transactionId);
			if (list) list.push(view);
			else map.set(view.transactionId, [view]);
		}
		return map;
	}

	reviewedBy(reviewerId: string, transactionIds: readonly string[]): Promise<Set<string>> {
		return this.reviews.reviewedBy(reviewerId, transactionIds);
	}
}
