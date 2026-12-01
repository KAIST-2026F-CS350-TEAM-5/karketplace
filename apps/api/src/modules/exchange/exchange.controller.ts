import { Controller } from '@nestjs/common';
import { routes, type RouteBodyOutput } from '@karketplace/contracts';
import { CurrentUser, type Principal } from '../../common/auth/auth.decorators.js';
import { Endpoint, type EndpointReturn } from '../../common/http/endpoint.decorator.js';
import { IdParam, ValidBody } from '../../common/http/params.js';
import { ActivityService } from './activity.service.js';
import { ExchangeQueryService } from './exchange-query.service.js';
import { ExchangeService } from './exchange.service.js';

@Controller()
export class ExchangeController {
	constructor(
		private readonly exchange: ExchangeService,
		private readonly query: ExchangeQueryService
	) {}

	@Endpoint(routes.proposeExchange)
	propose(
		@CurrentUser() me: Principal,
		@IdParam('id') conversationId: string,
		@ValidBody() body: RouteBodyOutput<typeof routes.proposeExchange>
	): Promise<EndpointReturn<typeof routes.proposeExchange>> {
		return this.exchange.propose(me, conversationId, body);
	}

	@Endpoint(routes.acceptProposal)
	accept(
		@CurrentUser() me: Principal,
		@IdParam('id') arrangementId: string
	): Promise<EndpointReturn<typeof routes.acceptProposal>> {
		return this.exchange.accept(me, arrangementId);
	}

	@Endpoint(routes.rejectProposal)
	reject(
		@CurrentUser() me: Principal,
		@IdParam('id') arrangementId: string
	): Promise<EndpointReturn<typeof routes.rejectProposal>> {
		return this.exchange.reject(me, arrangementId);
	}

	@Endpoint(routes.withdrawProposal)
	withdraw(
		@CurrentUser() me: Principal,
		@IdParam('id') arrangementId: string
	): Promise<EndpointReturn<typeof routes.withdrawProposal>> {
		return this.exchange.withdraw(me, arrangementId);
	}

	@Endpoint(routes.cancelTransaction)
	cancel(
		@CurrentUser() me: Principal,
		@IdParam('id') transactionId: string
	): Promise<EndpointReturn<typeof routes.cancelTransaction>> {
		return this.exchange.cancel(me, transactionId);
	}

	@Endpoint(routes.confirmTransactionCompletion)
	confirm(
		@CurrentUser() me: Principal,
		@IdParam('id') transactionId: string
	): Promise<EndpointReturn<typeof routes.confirmTransactionCompletion>> {
		return this.exchange.confirm(me, transactionId);
	}

	@Endpoint(routes.getTransaction)
	get(
		@CurrentUser() me: Principal,
		@IdParam('id') transactionId: string
	): Promise<EndpointReturn<typeof routes.getTransaction>> {
		return this.query.detailFor(transactionId, me.id);
	}
}

/** `GET /me/activity`. */
@Controller()
export class ActivityController {
	constructor(private readonly activity: ActivityService) {}

	@Endpoint(routes.getMyActivity)
	get(@CurrentUser() me: Principal): Promise<EndpointReturn<typeof routes.getMyActivity>> {
		return this.activity.forUser(me.id);
	}
}
