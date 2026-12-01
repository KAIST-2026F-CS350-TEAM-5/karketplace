import { Injectable } from '@nestjs/common';
import type { MyActivity } from '@karketplace/contracts';
import { ListingsService } from '../listings/listings.service.js';
import { RequestsService } from '../requests/requests.service.js';
import { ExchangeQueryService } from './exchange-query.service.js';

/** `getMyActivity`: the actor's listings, item requests and transaction summaries (each updatedAt desc). */
@Injectable()
export class ActivityService {
	constructor(
		private readonly listingQuery: ListingsService,
		private readonly requestQuery: RequestsService,
		private readonly exchangeQuery: ExchangeQueryService
	) {}

	async forUser(userId: string): Promise<MyActivity> {
		const [listings, requests, transactions] = await Promise.all([
			this.listingQuery.listByOwner(userId),
			this.requestQuery.listByRequester(userId),
			this.exchangeQuery.summariesFor(userId)
		]);
		return { listings, requests, transactions };
	}
}
