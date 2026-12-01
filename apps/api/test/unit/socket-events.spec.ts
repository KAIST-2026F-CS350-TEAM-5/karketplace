/**
 * Domain events to socket events (`SOCKET_RULES` through `SocketEventsSubscriber`), with a
 * recording `RealtimePublisher` and in-memory audience lookups: which frame goes to whom, that
 * frames carry ids only, and that sign-outs and password resets close sockets.
 */
import { serializeServerEvent, type ServerEvent } from '@karketplace/contracts';
import { beforeEach, describe, expect, it } from 'vitest';
import type { DomainEventMap, DomainEventName } from '../../src/common/events/domain-events.js';
import { EventBus } from '../../src/common/events/event-bus.js';
import {
	RealtimePublisher,
	type RealtimeAudience
} from '../../src/infrastructure/realtime/realtime-publisher.port.js';
import { SocketEventsSubscriber } from '../../src/modules/realtime/socket-events.subscriber.js';
import { AudienceLookups } from '../../src/modules/realtime/socket-rules.js';

class RecordingPublisher extends RealtimePublisher {
	readonly published: { to: RealtimeAudience; event: ServerEvent }[] = [];
	readonly revoked: string[] = [];
	readonly closedUsers: string[] = [];

	async publish(to: RealtimeAudience, event: ServerEvent): Promise<void> {
		this.published.push({ to, event });
	}

	async revokeSession(jti: string): Promise<void> {
		this.revoked.push(jti);
	}

	async closeUserSockets(userId: string): Promise<void> {
		this.closedUsers.push(userId);
	}
}

interface Pair {
	id: string;
	ownerId: string;
	counterpartId: string;
}

/** Conversations by subject and by user, as the conversation query service and directory see them. */
const conversationsOf = new Map<string, Pair[]>();
const lookups = {
	conversations: {
		conversationsOfListing: async (id: string) => conversationsOf.get(`listing:${id}`) ?? [],
		conversationsOfRequest: async (id: string) => conversationsOf.get(`request:${id}`) ?? [],
		participantIdsOfListing: async (id: string) =>
			(conversationsOf.get(`listing:${id}`) ?? []).flatMap((c) => [c.ownerId, c.counterpartId]),
		participantIdsOfRequest: async (id: string) =>
			(conversationsOf.get(`request:${id}`) ?? []).flatMap((c) => [c.ownerId, c.counterpartId])
	},
	directory: {
		conversationsOfUser: async (userId: string) =>
			[...conversationsOf.values()]
				.flat()
				.filter((c) => c.ownerId === userId || c.counterpartId === userId)
	}
} as unknown as AudienceLookups;

let events: EventBus;
let publisher: RecordingPublisher;

beforeEach(() => {
	conversationsOf.clear();
	events = new EventBus();
	publisher = new RecordingPublisher();
	new SocketEventsSubscriber(events, publisher, lookups).onModuleInit();
});

function publish<N extends DomainEventName>(name: N, payload: DomainEventMap[N]) {
	return events.publish(name, payload);
}

/** What was published, with audiences sorted so the order of ids does not matter. */
const sent = () =>
	publisher.published.map(({ to, event }) => ({
		to: 'userIds' in to ? [...to.userIds].sort() : 'admins',
		event
	}));

describe('FR-MSG-04: messages reach both participants live, unread counts the recipient', () => {
	it('announces a sent message to both participants and an unread change to the recipient', async () => {
		await publish('message.sent', {
			conversationId: 'c1',
			messageId: 'm1',
			senderId: 'kim',
			recipientId: 'owner'
		});

		expect(sent()).toEqual([
			{
				to: ['kim', 'owner'],
				event: { type: 'message.created', conversationId: 'c1', messageId: 'm1' }
			},
			{ to: ['owner'], event: { type: 'unread.changed' } }
		]);
	});

	it('counts a system message unread for both participants', async () => {
		await publish('message.systemPosted', {
			conversationId: 'c1',
			messageId: 'm2',
			participantIds: ['owner', 'kim']
		});

		expect(sent()).toEqual([
			{
				to: ['kim', 'owner'],
				event: { type: 'message.created', conversationId: 'c1', messageId: 'm2' }
			},
			{ to: ['kim', 'owner'], event: { type: 'unread.changed' } }
		]);
	});

	it('adds conversation.updated for a request response only when it opened the conversation', async () => {
		const response = {
			requestId: 'q1',
			conversationId: 'c2',
			messageId: 'm3',
			responderId: 'kim',
			requesterId: 'lee'
		};

		await publish('request.responded', { ...response, conversationCreated: true });
		const opened = sent();
		publisher.published.length = 0;
		await publish('request.responded', { ...response, conversationCreated: false });

		expect(opened.map((d) => d.event.type)).toEqual([
			'message.created',
			'unread.changed',
			'conversation.updated'
		]);
		expect(opened[2]).toEqual({
			to: ['kim', 'lee'],
			event: { type: 'conversation.updated', conversationId: 'c2' }
		});
		expect(sent().map((d) => d.event.type)).toEqual(['message.created', 'unread.changed']);
	});

	it('announces a new or read notification to its recipient only', async () => {
		await publish('notification.created', {
			notificationId: 'n1',
			recipientId: 'kim',
			type: 'MESSAGE'
		});
		await publish('notifications.read', { userId: 'kim' });

		expect(sent()).toEqual([
			{ to: ['kim'], event: { type: 'notification.created', notificationId: 'n1' } },
			{ to: ['kim'], event: { type: 'unread.changed' } }
		]);
	});
});

describe('FR-EX-04: both participants see an arrangement change live', () => {
	it('sends transaction.updated and conversation.updated to both participants', async () => {
		await publish('exchange.accepted', {
			transactionId: 't1',
			conversationId: 'c1',
			arrangementId: 'a1',
			listingId: 'l1',
			acceptedById: 'owner',
			participantIds: ['owner', 'kim'],
			isChange: false
		});

		expect(sent()).toEqual([
			{
				to: ['kim', 'owner'],
				event: { type: 'transaction.updated', transactionId: 't1', conversationId: 'c1' }
			},
			{ to: ['kim', 'owner'], event: { type: 'conversation.updated', conversationId: 'c1' } }
		]);
	});

	it('tells both sides when one confirms completion', async () => {
		await publish('transaction.completionConfirmed', {
			transactionId: 't1',
			conversationId: 'c1',
			confirmerId: 'kim',
			otherId: 'owner'
		});

		expect(sent().map((d) => d.to)).toEqual([
			['kim', 'owner'],
			['kim', 'owner']
		]);
	});
});

describe('NFR-SEC-03: listing and request changes reach the owner and their conversations only', () => {
	beforeEach(() => {
		conversationsOf.set('listing:l1', [
			{ id: 'c1', ownerId: 'owner', counterpartId: 'kim' },
			{ id: 'c2', ownerId: 'owner', counterpartId: 'lee' }
		]);
	});

	it('sends listing.updated once to the owner and each participant', async () => {
		await publish('listing.changed', { listingId: 'l1', ownerId: 'owner' });

		expect(sent()).toEqual([
			{ to: ['kim', 'lee', 'owner'], event: { type: 'listing.updated', listingId: 'l1' } }
		]);
	});

	it('updates each conversation of a listing whose status changed, for its two participants', async () => {
		await publish('listing.statusChanged', {
			listingId: 'l1',
			ownerId: 'owner',
			from: 'AVAILABLE',
			to: 'COMPLETED',
			actorId: 'owner'
		});

		expect(sent()).toEqual([
			{ to: ['kim', 'owner'], event: { type: 'conversation.updated', conversationId: 'c1' } },
			{ to: ['lee', 'owner'], event: { type: 'conversation.updated', conversationId: 'c2' } }
		]);
	});

	it('sends request.updated to the requester alone when nobody has responded', async () => {
		await publish('request.changed', { requestId: 'q9', requesterId: 'lee' });

		expect(sent()).toEqual([{ to: ['lee'], event: { type: 'request.updated', requestId: 'q9' } }]);
	});
});

describe('FR-MOD-05, FR-MOD-07: moderation reaches administrators and the restricted user', () => {
	it('sends report.updated to administrators only', async () => {
		await publish('report.changed', { reportId: 'r1' });

		expect(sent()).toEqual([{ to: 'admins', event: { type: 'report.updated', reportId: 'r1' } }]);
	});

	it('updates the locks of every conversation of a restricted user', async () => {
		conversationsOf.set('listing:l1', [{ id: 'c1', ownerId: 'owner', counterpartId: 'kim' }]);
		conversationsOf.set('request:q1', [{ id: 'c3', ownerId: 'lee', counterpartId: 'kim' }]);

		await publish('user.restricted', {
			restrictionId: 'x1',
			userId: 'kim',
			reportId: null,
			scope: 'COMMUNICATE',
			endsAt: null
		});

		expect(sent()).toEqual([
			{ to: ['kim', 'owner'], event: { type: 'conversation.updated', conversationId: 'c1' } },
			{ to: ['kim', 'lee'], event: { type: 'conversation.updated', conversationId: 'c3' } }
		]);
	});

	it('tells the user and their conversations when a restriction expires', async () => {
		conversationsOf.set('listing:l1', [{ id: 'c1', ownerId: 'owner', counterpartId: 'kim' }]);

		await publish('user.restrictionExpired', { restrictionId: 'x1', userId: 'kim' });

		expect(sent()).toEqual([
			{ to: ['kim'], event: { type: 'account.updated' } },
			{ to: ['kim', 'owner'], event: { type: 'conversation.updated', conversationId: 'c1' } }
		]);
	});
});

describe('FR-AUTH-08, FR-AUTH-10: session ends close sockets on every replica', () => {
	it('revokes the signed-out session and closes every socket after a password reset', async () => {
		await publish('session.revoked', { userId: 'kim', jti: 'laptop' });
		await publish('user.passwordReset', { userId: 'lee' });

		expect(publisher.revoked).toEqual(['laptop']);
		expect(publisher.closedUsers).toEqual(['lee']);
		expect(publisher.published).toEqual([]);
	});
});

describe('NFR-SEC-04 (SDD D-03): socket frames carry ids only', () => {
	it('publishes only frames the ServerEvent contract accepts', async () => {
		conversationsOf.set('listing:l1', [{ id: 'c1', ownerId: 'owner', counterpartId: 'kim' }]);
		await publish('message.sent', {
			conversationId: 'c1',
			messageId: 'm1',
			senderId: 'kim',
			recipientId: 'owner'
		});
		await publish('listing.changed', { listingId: 'l1', ownerId: 'owner' });
		await publish('report.changed', { reportId: 'r1' });
		await publish('account.changed', { userId: 'kim' });

		for (const { event } of publisher.published) {
			expect(() => serializeServerEvent(event)).not.toThrow();
			expect(Object.keys(event).every((k) => k === 'type' || k.endsWith('Id'))).toBe(true);
		}
	});
});
