/**
 * Appending messages. Every message takes the next `seq` from `Conversation.lastSeq` under the
 * conversation row lock, so order within a conversation is total. Exported:
 *
 *   // exchange, inside its @Transactional() method (joins it; delivered after commit):
 *   await this.messages.postSystemMessage(conversationId, 'The exchange was canceled.');
 */
import { Injectable } from '@nestjs/common';
import type { Message } from '@karketplace/contracts';
import type { Principal } from '../../common/auth/auth.decorators.js';
import { AppError, conflict } from '../../common/errors/app-error.js';
import { EventBus } from '../../common/events/event-bus.js';
import { Transactional } from '../../common/persistence/transactional.js';
import { ConversationQueryService } from './conversation-query.service.js';
import { otherParticipant, sendDecision } from './conversation.policy.js';
import {
	ConversationRepository,
	MessageRepository,
	type MessageRecord
} from './conversation.repository.js';
import { toMessageView } from './conversations.views.js';

@Injectable()
export class MessageService {
	constructor(
		private readonly conversations: ConversationRepository,
		private readonly messages: MessageRepository,
		private readonly query: ConversationQueryService,
		private readonly events: EventBus
	) {}

	/**
	 * `sendMessage`: NOT_FOUND for non-participants; the lock decides (SELF_RESTRICTED →
	 * RESTRICTED, other locks → CONFLICT, with the lock message); then the message, the sender's
	 * read position at it, and `message.sent` (→ MESSAGE notification, `message.created`).
	 */
	@Transactional()
	async send(
		me: Principal,
		conversationId: string,
		body: string,
		clientMessageId?: string
	): Promise<Message> {
		const conversation = await this.query.assertParticipant(conversationId, me.id);
		const retryId = clientMessageId?.toLowerCase() ?? null;
		if (retryId) {
			await this.conversations.lockById(conversation.id);
			const stored = await this.messages.findByClientMessageId(conversation.id, retryId);
			if (stored) {
				if (stored.senderId !== me.id) throw conflict('Use a new message identifier.');
				return toMessageView(stored);
			}
		}
		const verdict = sendDecision(await this.query.lockFor(conversation, me.id));
		if (!verdict.ok) throw new AppError(verdict.code, verdict.message);
		const message = await this.append(conversation.id, me.id, body, retryId);
		await this.events.publish('message.sent', {
			conversationId: conversation.id,
			messageId: message.id,
			senderId: me.id,
			recipientId: otherParticipant(conversation, me.id)
		});
		return toMessageView(message);
	}

	/**
	 * A system message (sender `null`) in any conversation, whatever its lock. Joins the caller's
	 * transaction. Counts as unread for both participants. Publishes `message.systemPosted`
	 * (→ `message.created` to both). NOT_FOUND if the conversation does not exist.
	 */
	@Transactional()
	async postSystemMessage(
		conversationId: string,
		body: string,
		actorId: string | null = null
	): Promise<Message> {
		const conversation = await this.query.getOrFail(conversationId);
		const message = await this.append(conversation.id, null, body, null, actorId);
		await this.events.publish('message.systemPosted', {
			conversationId: conversation.id,
			messageId: message.id,
			participantIds: [conversation.ownerId, conversation.counterpartId]
		});
		return toMessageView(message);
	}

	/**
	 * Allocate `seq`, store the message, move a student sender's read position to it. Must run
	 * inside a transaction (the conversation row lock is held until it ends).
	 */
	async append(
		conversationId: string,
		senderId: string | null,
		body: string,
		clientMessageId: string | null = null,
		actorId: string | null = null
	): Promise<MessageRecord> {
		const now = new Date();
		const seq = await this.conversations.allocateSeq(conversationId, now);
		const message = await this.messages.create({
			conversationId,
			seq,
			senderId,
			clientMessageId,
			actorId,
			body,
			createdAt: now
		});
		if (senderId) await this.conversations.advanceRead(conversationId, senderId, seq, now);
		return message;
	}
}
