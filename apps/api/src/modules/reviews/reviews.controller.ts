import { Controller } from '@nestjs/common';
import { routes, type RouteBodyOutput, type RouteQueryOutput } from '@karketplace/contracts';
import { CurrentUser, type Principal } from '../../common/auth/auth.decorators.js';
import { Endpoint, type EndpointReturn } from '../../common/http/endpoint.decorator.js';
import { IdParam, ValidBody, ValidQuery } from '../../common/http/params.js';
import { ProfilesService } from './profiles.service.js';
import { ReviewsService } from './reviews.service.js';

@Controller()
export class ReviewsController {
	constructor(
		private readonly reviews: ReviewsService,
		private readonly profiles: ProfilesService
	) {}

	@Endpoint(routes.createReview)
	create(
		@CurrentUser() me: Principal,
		@IdParam('id') transactionId: string,
		@ValidBody() body: RouteBodyOutput<typeof routes.createReview>
	): Promise<EndpointReturn<typeof routes.createReview>> {
		return this.reviews.create(me, transactionId, body);
	}

	@Endpoint(routes.deleteReview)
	delete(
		@CurrentUser() me: Principal,
		@IdParam('id') reviewId: string
	): Promise<EndpointReturn<typeof routes.deleteReview>> {
		return this.reviews.delete(me, reviewId);
	}

	@Endpoint(routes.getProfile)
	profile(@IdParam('id') userId: string): Promise<EndpointReturn<typeof routes.getProfile>> {
		return this.profiles.profile(userId);
	}

	@Endpoint(routes.listUserReviews)
	list(
		@IdParam('id') userId: string,
		@ValidQuery() q: RouteQueryOutput<typeof routes.listUserReviews>
	): Promise<EndpointReturn<typeof routes.listUserReviews>> {
		return this.reviews.listAbout(userId, q.limit, q.cursor);
	}
}
