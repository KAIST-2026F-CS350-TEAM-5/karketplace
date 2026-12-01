import { Module } from '@nestjs/common';
import { ListingsModule } from '../listings/listings.module.js';
import { RequestsModule } from '../requests/requests.module.js';
import { UsersModule } from '../users/users.module.js';
import { ConversationExchange } from './conversation-exchange.port.js';
import { ConversationQueryService } from './conversation-query.service.js';
import { ConversationRepository, MessageRepository } from './conversation.repository.js';
import { ConversationsController } from './conversations.controller.js';
import { ConversationsService } from './conversations.service.js';
import { MessageService } from './message.service.js';
import {
	PrismaConversationRepository,
	PrismaMessageRepository
} from './prisma-conversation.repository.js';

/**
 * Conversations and messages, including the Request Response route. Exports for other modules:
 * - `ConversationQueryService`: participants, subject, `assertParticipant`, `lockFor`,
 *   conversations / participant ids of a listing or request, `unreadTotalFor`.
 * - `MessageService`: `postSystemMessage` (exchange).
 * - `ConversationExchange`: the exchange module binds its `ConversationExchangeView` here.
 */
@Module({
	imports: [UsersModule, ListingsModule, RequestsModule],
	controllers: [ConversationsController],
	providers: [
		ConversationsService,
		ConversationQueryService,
		MessageService,
		ConversationExchange,
		{ provide: ConversationRepository, useClass: PrismaConversationRepository },
		{ provide: MessageRepository, useClass: PrismaMessageRepository }
	],
	exports: [ConversationQueryService, MessageService, ConversationExchange]
})
export class ConversationsModule {}
