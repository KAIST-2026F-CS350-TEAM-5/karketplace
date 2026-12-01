import { Module } from '@nestjs/common';
import { ConversationsModule } from '../conversations/conversations.module.js';
import { SocketEventsSubscriber } from './socket-events.subscriber.js';
import {
	AudienceLookups,
	ConversationDirectory,
	PrismaConversationDirectory
} from './socket-rules.js';

/**
 * Domain events → socket events, published through `RealtimePublisher` (Valkey). No sockets
 * here: the HTTP app gets it through `RealtimeModule`, and command-line processes (job runner,
 * seed) import it alone so their events still reach the sockets held by the running API.
 */
@Module({
	imports: [ConversationsModule],
	providers: [
		SocketEventsSubscriber,
		AudienceLookups,
		{ provide: ConversationDirectory, useClass: PrismaConversationDirectory }
	]
})
export class RealtimeEventsModule {}
