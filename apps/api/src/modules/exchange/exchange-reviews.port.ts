/**
 * What exchange views need from reviews (`TransactionDetail.reviews`, `canReview`), without the
 * exchange module importing the reviews module (reviews imports exchange, never the reverse). The
 * reviews module implements `ExchangeReviewsView` and binds it at start-up, the same shape as
 * `ListingLifecycle` and `ConversationExchange`:
 *
 *   @Injectable()
 *   export class ReviewsExchangeView extends ExchangeReviewsView implements OnModuleInit {
 *     constructor(private readonly registry: ExchangeReviews, ...) { super(); }
 *     onModuleInit() { this.registry.bind(this); }
 *     ...
 *   }
 *
 * Until something is bound, `NoReviewsView` answers "no reviews".
 */
import { Injectable, Logger } from '@nestjs/common';
import type { Review } from '@karketplace/contracts';

export abstract class ExchangeReviewsView {
	/** Non-deleted reviews per transaction id, `createdAt` asc; transactions without any absent. */
	abstract reviewsOf(transactionIds: readonly string[]): Promise<Map<string, Review[]>>;
	/** Ids of these transactions the user has reviewed, including reviews that were purged. */
	abstract reviewedBy(reviewerId: string, transactionIds: readonly string[]): Promise<Set<string>>;
}

export class NoReviewsView extends ExchangeReviewsView {
	async reviewsOf(): Promise<Map<string, Review[]>> {
		return new Map();
	}

	async reviewedBy(): Promise<Set<string>> {
		return new Set();
	}
}

/** Holds the bound view. Exported by `ExchangeModule`; reviews binds once in `onModuleInit`. */
@Injectable()
export class ExchangeReviews {
	private readonly logger = new Logger('ExchangeReviews');
	private current: ExchangeReviewsView = new NoReviewsView();
	private bound = false;

	bind(view: ExchangeReviewsView): void {
		if (this.bound) throw new Error('ExchangeReviewsView is already bound');
		this.current = view;
		this.bound = true;
		this.logger.log(`Bound ${view.constructor.name}`);
	}

	get isBound(): boolean {
		return this.bound;
	}

	get view(): ExchangeReviewsView {
		return this.current;
	}
}
