import { Module } from '@nestjs/common';
import { ExchangeModule } from '../exchange/exchange.module.js';
import { UsersModule } from '../users/users.module.js';
import { PrismaReviewRepository } from './prisma-review.repository.js';
import { ProfilesService } from './profiles.service.js';
import { ReviewRepository } from './review.repository.js';
import { ReviewsExchangeView } from './reviews-exchange.view.js';
import { ReviewsController } from './reviews.controller.js';
import { ReviewsService } from './reviews.service.js';

/**
 * Reviews and public profiles (`GET /users/:id`, `GET /users/:id/reviews`). Imports exchange (for
 * the transaction a review is about) and binds `ExchangeReviewsView` there, so exchange never
 * imports reviews. Exports `ReviewsService` (`purgeDeleted` for jobs) and `ProfilesService`.
 */
@Module({
	imports: [UsersModule, ExchangeModule],
	controllers: [ReviewsController],
	providers: [
		ReviewsService,
		ProfilesService,
		ReviewsExchangeView,
		{ provide: ReviewRepository, useClass: PrismaReviewRepository }
	],
	exports: [ReviewsService, ProfilesService]
})
export class ReviewsModule {}
