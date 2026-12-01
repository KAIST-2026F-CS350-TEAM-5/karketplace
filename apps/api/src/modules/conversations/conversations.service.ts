/**
 * Conversation use cases behind the controllers: open a listing conversation, respond to an item
 * request, mark read. Reads are in `ConversationQueryService`, messages in `MessageService`.
 */
import { Injectable } from '@nestjs/common';
import type { Id } from '@karketplace/contracts';
import type { Principal } from '../../common/auth/auth.decorators.js';
import { AppError, forbidden, notFound } from '../../common/errors/app-error.js';
import { EventBus } from '../../common/events/event-bus.js';
import { isUuid } from '../../common/http/params.js';
import { Transactional } from '../../common/persistence/transactional.js';
import { ListingsService } from '../listings/listings.service.js';
import { RequestStateService } from '../requests/request-state.service.js';
import { RestrictionPolicy } from '../users/restriction-policy.service.js';
import { ConversationQueryService } from './conversation-query.service.js';
import { CONVERSATION_MESSAGES, openListingDecision } from './conversation.policy.js';
import { ConversationRepository } from './conversation.repository.js';
import { MessageService } from './message.service.js';

export interface OpenedConversation {
	conversationId: Id;
	created: boolean;
}

@Injectable()
export class ConversationsService {
	constructor(
		private readonly conversations: ConversationRepository,
		private readonly query: ConversationQueryService,
		private readonly messages: MessageService,
		private readonly listingQuery: ListingsService,
		private readonly requestState: RequestStateService,
		private readonly restrictions: RestrictionPolicy,
		private readonly events: EventBus
	) {}

	/**
	 * `openListingConversation`: the actor's existing conversation on the listing whatever its
	 * state (`created: false`, 200), else NOT_FOUND / FORBIDDEN own / CONFLICT reserved or
	 * unavailable / RESTRICTED (COMMUNICATE) / FORBIDDEN owner blocked, then an empty conversation
	 * with the actor's read marker at now (201).
	 */
	@Transactional()
	async openListingConversation(me: Principal, listingId: string): Promise<OpenedConversation> {
		if (!isUuid(listingId)) throw notFound(CONVERSATION_MESSAGES.listingNotFound);
		const subject = { listingId: listingId.toLowerCase() };
		const existing = await this.conversations.findBySubjectAndCounterpart(subject, me.id);
		if (existing) return { conversationId: existing.id, created: false };

		const listing = await this.listingQuery.findById(subject.listingId);
		if (!listing) throw notFound(CONVERSATION_MESSAGES.listingNotFound);
		const verdict = openListingDecision(listing, me.id);
		if (!verdict.ok) throw new AppError(verdict.code, verdict.message);
		await this.restrictions.assertAllowed(me.id, 'COMMUNICATE');
		if (await this.restrictions.isBlocked(listing.ownerId, 'COMMUNICATE')) {
			throw forbidden(CONVERSATION_MESSAGES.ownerBlocked);
		}

		await this.conversations.lockOpening(subject, me.id);
		const raced = await this.conversations.findBySubjectAndCounterpart(subject, me.id);
		if (raced) return { conversationId: raced.id, created: false };
		const conversation = await this.conversations.create({
			subject,
			ownerId: listing.ownerId,
			counterpartId: me.id,
			openedBy: me.id,
			now: new Date()
		});
		await this.events.publish('conversation.opened', {
			conversationId: conversation.id,
			ownerId: conversation.ownerId,
			counterpartId: conversation.counterpartId
		});
		return { conversationId: conversation.id, created: true };
	}

	/**
	 * `respondToRequest`: under the request row lock (`lockForResponse` checks NOT_FOUND,
	 * FORBIDDEN own, CONFLICT closed, RESTRICTED, FORBIDDEN requester blocked), reuse the actor's
	 * conversation on the request or create one, append the message (the actor's read marker moves
	 * to it), publish `request.responded`. One transaction.
	 */
	@Transactional()
	async respondToRequest(
		me: Principal,
		requestId: string,
		body: string
	): Promise<{ conversationId: Id }> {
		const request = await this.requestState.lockForResponse(requestId, me);
		const subject = { requestId: request.id };
		const existing = await this.conversations.findBySubjectAndCounterpart(subject, me.id);
		const conversation =
			existing ??
			(await this.conversations.create({
				subject,
				ownerId: request.requesterId,
				counterpartId: me.id,
				openedBy: me.id,
				now: new Date()
			}));
		const message = await this.messages.append(conversation.id, me.id, body);
		await this.events.publish('request.responded', {
			requestId: request.id,
			conversationId: conversation.id,
			messageId: message.id,
			responderId: me.id,
			requesterId: request.requesterId,
			conversationCreated: !existing
		});
		return { conversationId: conversation.id };
	}

	/**
	 * `markConversationRead`: the actor's read position → `lastSeq`. Idempotent. Publishes
	 * `conversation.read` with `messagesChanged` on every call (the notifications module also marks
	 * the conversation's notifications read and decides whether `unread.changed` is due).
	 */
	@Transactional()
	async markRead(me: Principal, conversationId: string): Promise<boolean> {
		const conversation = await this.query.assertParticipant(conversationId, me.id);
		const changed = await this.conversations.markRead(conversation.id, me.id, new Date());
		await this.events.publish('conversation.read', {
			conversationId: conversation.id,
			userId: me.id,
			messagesChanged: changed
		});
		return changed;
	}
}
