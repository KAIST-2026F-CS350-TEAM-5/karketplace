import { Controller } from '@nestjs/common';
import { routes, type RouteBodyOutput, type RouteQueryOutput } from '@karketplace/contracts';
import { CurrentUser, type Principal } from '../../common/auth/auth.decorators.js';
import { Endpoint, type EndpointReturn } from '../../common/http/endpoint.decorator.js';
import { IdParam, ValidBody, ValidQuery } from '../../common/http/params.js';
import { RequestsService } from './requests.service.js';

@Controller()
export class RequestsController {
	constructor(private readonly requests: RequestsService) {}

	@Endpoint(routes.listRequests)
	list(
		@ValidQuery() query: RouteQueryOutput<typeof routes.listRequests>
	): Promise<EndpointReturn<typeof routes.listRequests>> {
		return this.requests.list(query);
	}

	@Endpoint(routes.getRequest)
	get(
		@CurrentUser() me: Principal,
		@IdParam('id') id: string
	): Promise<EndpointReturn<typeof routes.getRequest>> {
		return this.requests.get(me, id);
	}

	@Endpoint(routes.createRequest)
	create(
		@CurrentUser() me: Principal,
		@ValidBody() body: RouteBodyOutput<typeof routes.createRequest>
	): Promise<EndpointReturn<typeof routes.createRequest>> {
		return this.requests.create(me, body);
	}

	@Endpoint(routes.updateRequest)
	update(
		@CurrentUser() me: Principal,
		@IdParam('id') id: string,
		@ValidBody() body: RouteBodyOutput<typeof routes.updateRequest>
	): Promise<EndpointReturn<typeof routes.updateRequest>> {
		return this.requests.update(me, id, body);
	}

	@Endpoint(routes.fulfillRequest)
	fulfill(
		@CurrentUser() me: Principal,
		@IdParam('id') id: string
	): Promise<EndpointReturn<typeof routes.fulfillRequest>> {
		return this.requests.fulfill(me, id);
	}

	@Endpoint(routes.cancelRequest)
	cancel(
		@CurrentUser() me: Principal,
		@IdParam('id') id: string
	): Promise<EndpointReturn<typeof routes.cancelRequest>> {
		return this.requests.cancel(me, id);
	}

	@Endpoint(routes.removeRequest)
	remove(
		@CurrentUser() me: Principal,
		@IdParam('id') id: string
	): Promise<EndpointReturn<typeof routes.removeRequest>> {
		return this.requests.remove(me, id);
	}
}
