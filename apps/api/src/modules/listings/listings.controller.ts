import { Controller } from '@nestjs/common';
import { routes, type RouteBodyOutput, type RouteQueryOutput } from '@karketplace/contracts';
import { CurrentUser, type Principal } from '../../common/auth/auth.decorators.js';
import { Endpoint, type EndpointReturn } from '../../common/http/endpoint.decorator.js';
import { IdParam, IfMatchVersion, ValidBody, ValidQuery } from '../../common/http/params.js';
import { ListingsService } from './listings.service.js';

@Controller()
export class ListingsController {
	constructor(private readonly listings: ListingsService) {}

	@Endpoint(routes.searchListings)
	search(
		@ValidQuery() query: RouteQueryOutput<typeof routes.searchListings>
	): Promise<EndpointReturn<typeof routes.searchListings>> {
		return this.listings.search(query);
	}

	@Endpoint(routes.getListing)
	get(
		@CurrentUser() me: Principal,
		@IdParam('id') id: string
	): Promise<EndpointReturn<typeof routes.getListing>> {
		return this.listings.get(me, id);
	}

	@Endpoint(routes.createListing)
	create(
		@CurrentUser() me: Principal,
		@ValidBody() body: RouteBodyOutput<typeof routes.createListing>
	): Promise<EndpointReturn<typeof routes.createListing>> {
		return this.listings.create(me, body);
	}

	@Endpoint(routes.updateListing)
	update(
		@CurrentUser() me: Principal,
		@IdParam('id') id: string,
		@ValidBody() body: RouteBodyOutput<typeof routes.updateListing>,
		@IfMatchVersion() version: number | null
	): Promise<EndpointReturn<typeof routes.updateListing>> {
		return this.listings.update(me, id, body, version);
	}

	@Endpoint(routes.removeListing)
	remove(
		@CurrentUser() me: Principal,
		@IdParam('id') id: string
	): Promise<EndpointReturn<typeof routes.removeListing>> {
		return this.listings.remove(me, id);
	}

	@Endpoint(routes.completeListingExternally)
	completeExternally(
		@CurrentUser() me: Principal,
		@IdParam('id') id: string
	): Promise<EndpointReturn<typeof routes.completeListingExternally>> {
		return this.listings.completeExternally(me, id);
	}
}
