/**
 * The one table from domain events to socket events: for each event, which frames go to whom.
 * Frames carry ids only. Audiences are the people entitled to the record: participants, owners,
 * the recipient, or every administrator (`{ admins: true }`). Rules only read; the subscriber
 * publishes the result through `RealtimePublisher` (Valkey), so every replica delivers it.
 *
 * Not here: `session.revoked` and `user.passwordReset` close sockets (see the subscriber).
 */
import { Injectable } from '@nestjs/common';
import type { ServerEvent } from '@karketplace/contracts';
import type { DomainEventMap, DomainEventName } from '../../common/events/domain-events.js';
import { PrismaRepository } from '../../common/persistence/prisma-repository.js';
import type { RealtimeAudience } from '../../infrastructure/realtime/realtime-publisher.port.js';
import { ConversationQueryService } from '../conversations/conversation-query.service.js';

export interface Delivery {
	to: RealtimeAudience;
	event: ServerEvent;
}

interface ConversationPair {
	id: string;
	ownerId: string;
	counterpartId: string;
}

/** Conversations a user takes part in (no module exports this; read-only port). */
export abstract class ConversationDirectory {
	abstract conversationsOfUser(userId: string): Promise<ConversationPair[]>;
}

@Injectable()
export class PrismaConversationDirectory extends PrismaRepository implements ConversationDirectory {
	conversationsOfUser(userId: string): Promise<ConversationPair[]> {
		return this.db.conversation.findMany({
			where: { OR: [{ ownerId: userId }, { counterpartId: userId }] },
			select: { id: true, ownerId: true, counterpartId: true }
		});
	}
}

/** Lookups the rules share. */
@Injectable()
export class AudienceLookups {
	constructor(
		readonly conversations: ConversationQueryService,
		readonly directory: ConversationDirectory
	) {}
}

type Rule<N extends DomainEventName> = (
	payload: DomainEventMap[N],
	lookups: AudienceLookups
) => Promise<Delivery[]> | Delivery[];

const users = (...ids: (string | readonly string[])[]): RealtimeAudience => ({
	userIds: [...new Set(ids.flat())]
});

const conversationUpdated = (c: ConversationPair): Delivery => ({
	to: users(c.ownerId, c.counterpartId),
	event: { type: 'conversation.updated', conversationId: c.id }
});

/** `transaction.updated` + `conversation.updated` to both participants (every exchange event). */
const exchangeChanged = (
	e: { transactionId: string; conversationId: string },
	participantIds: readonly string[]
): Delivery[] => [
	{
		to: users(participantIds),
		event: {
			type: 'transaction.updated',
			transactionId: e.transactionId,
			conversationId: e.conversationId
		}
	},
	{
		to: users(participantIds),
		event: { type: 'conversation.updated', conversationId: e.conversationId }
	}
];

/** A restriction of one participant can change the lock of every conversation they are in. */
const restrictionChanged = async (userId: string, l: AudienceLookups): Promise<Delivery[]> => [
	{ to: users(userId), event: { type: 'account.updated' } },
	...(await l.directory.conversationsOfUser(userId)).map(conversationUpdated)
];

export const SOCKET_RULES: { [N in DomainEventName]?: Rule<N> } = {
	/* conversations and messages */
	'message.sent': (e) => [
		{
			to: users(e.senderId, e.recipientId),
			event: { type: 'message.created', conversationId: e.conversationId, messageId: e.messageId }
		},
		{ to: users(e.recipientId), event: { type: 'unread.changed' } }
	],
	/** System messages count as unread for both participants. */
	'message.systemPosted': (e) => [
		{
			to: users(e.participantIds),
			event: { type: 'message.created', conversationId: e.conversationId, messageId: e.messageId }
		},
		{ to: users(e.participantIds), event: { type: 'unread.changed' } }
	],
	'conversation.opened': (e) => [
		conversationUpdated({
			id: e.conversationId,
			ownerId: e.ownerId,
			counterpartId: e.counterpartId
		})
	],
	'request.responded': (e) => [
		{
			to: users(e.responderId, e.requesterId),
			event: { type: 'message.created', conversationId: e.conversationId, messageId: e.messageId }
		},
		{ to: users(e.requesterId), event: { type: 'unread.changed' } },
		...(e.conversationCreated
			? [
					conversationUpdated({
						id: e.conversationId,
						ownerId: e.requesterId,
						counterpartId: e.responderId
					})
				]
			: [])
	],

	/* listings and requests: owner + their conversations' participants; locks follow status */
	'listing.changed': async (e, l) => [
		{
			to: users(e.ownerId, await l.conversations.participantIdsOfListing(e.listingId)),
			event: { type: 'listing.updated', listingId: e.listingId }
		}
	],
	'listing.statusChanged': async (e, l) =>
		(await l.conversations.conversationsOfListing(e.listingId)).map(conversationUpdated),
	'request.changed': async (e, l) => [
		{
			to: users(e.requesterId, await l.conversations.participantIdsOfRequest(e.requestId)),
			event: { type: 'request.updated', requestId: e.requestId }
		}
	],
	'request.statusChanged': async (e, l) =>
		(await l.conversations.conversationsOfRequest(e.requestId)).map(conversationUpdated),

	/* exchange */
	'exchange.proposed': (e) => exchangeChanged(e, [e.proposerId, e.recipientId]),
	'exchange.accepted': (e) => exchangeChanged(e, e.participantIds),
	'exchange.rejected': (e) => exchangeChanged(e, [e.rejectedById, e.proposerId]),
	'exchange.withdrawn': (e) => exchangeChanged(e, e.participantIds),
	'exchange.expired': (e) => exchangeChanged(e, e.participantIds),
	'transaction.canceled': (e) => exchangeChanged(e, e.participantIds),
	'transaction.completionConfirmed': (e) => exchangeChanged(e, [e.confirmerId, e.otherId]),
	'transaction.completed': (e) => exchangeChanged(e, e.participantIds),

	/* moderation and accounts */
	'report.changed': (e) => [
		{ to: { admins: true }, event: { type: 'report.updated', reportId: e.reportId } }
	],
	/** `account.updated` comes from `account.changed`; here only the locks of their conversations. */
	'user.restricted': async (e, l) =>
		(await l.directory.conversationsOfUser(e.userId)).map(conversationUpdated),
	'user.restrictionLifted': async (e, l) =>
		(await l.directory.conversationsOfUser(e.userId)).map(conversationUpdated),
	/** Published by the restriction-expiry job only; nobody else sends `account.changed` for it. */
	'user.restrictionExpired': (e, l) => restrictionChanged(e.userId, l),
	'account.changed': (e) => [{ to: users(e.userId), event: { type: 'account.updated' } }],

	/* notifications */
	'notification.created': (e) => [
		{
			to: users(e.recipientId),
			event: { type: 'notification.created', notificationId: e.notificationId }
		}
	],
	'notifications.read': (e) => [{ to: users(e.userId), event: { type: 'unread.changed' } }]
};
