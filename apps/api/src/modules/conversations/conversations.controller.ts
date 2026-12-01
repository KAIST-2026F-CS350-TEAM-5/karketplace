import { Controller } from '@nestjs/common';
import { routes, type RouteBodyOutput, type RouteQueryOutput } from '@karketplace/contracts';
import { CurrentUser, type Principal } from '../../common/auth/auth.decorators.js';
import { Endpoint, type EndpointReturn } from '../../common/http/endpoint.decorator.js';
import { IdParam, ValidBody, ValidQuery } from '../../common/http/params.js';
import { withStatus } from '../../common/http/with-status.js';
import { ConversationQueryService } from './conversation-query.service.js';
import { ConversationsService } from './conversations.service.js';
import { MessageService } from './message.service.js';

@Controller()
export class ConversationsController {
	constructor(
		private readonly conversations: ConversationsService,
		private readonly query: ConversationQueryService,
		private readonly messages: MessageService
	) {}

	@Endpoint(routes.listConversations)
	list(
		@CurrentUser() me: Principal,
		@ValidQuery() q: RouteQueryOutput<typeof routes.listConversations>
	): Promise<EndpointReturn<typeof routes.listConversations>> {
		return this.query.page(me.id, q.limit, q.cursor);
	}

	@Endpoint(routes.openListingConversation)
	async open(
		@CurrentUser() me: Principal,
		@ValidBody() body: RouteBodyOutput<typeof routes.openListingConversation>
	): Promise<EndpointReturn<typeof routes.openListingConversation>> {
		const opened = await this.conversations.openListingConversation(me, body.listingId);
		return withStatus(opened.created ? 201 : 200, { conversationId: opened.conversationId });
	}

	@Endpoint(routes.getConversation)
	get(
		@CurrentUser() me: Principal,
		@IdParam('id') id: string
	): Promise<EndpointReturn<typeof routes.getConversation>> {
		return this.query.detail(id, me.id);
	}

	@Endpoint(routes.markConversationRead)
	async markRead(
		@CurrentUser() me: Principal,
		@IdParam('id') id: string
	): Promise<EndpointReturn<typeof routes.markConversationRead>> {
		await this.conversations.markRead(me, id);
	}

	@Endpoint(routes.sendMessage)
	send(
		@CurrentUser() me: Principal,
		@IdParam('id') id: string,
		@ValidBody() body: RouteBodyOutput<typeof routes.sendMessage>
	): Promise<EndpointReturn<typeof routes.sendMessage>> {
		return this.messages.send(me, id, body.body, body.clientMessageId);
	}

	/** `POST /requests/:id/responses`: here because a Request Response creates a conversation. */
	@Endpoint(routes.respondToRequest)
	respond(
		@CurrentUser() me: Principal,
		@IdParam('id') id: string,
		@ValidBody() body: RouteBodyOutput<typeof routes.respondToRequest>
	): Promise<EndpointReturn<typeof routes.respondToRequest>> {
		return this.conversations.respondToRequest(me, id, body.message);
	}
}
