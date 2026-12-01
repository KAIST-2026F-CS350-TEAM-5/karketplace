/**
 * The in-app inbox: domain events to inbox rows (`NOTIFICATION_RULES` through
 * `NotificationsSubscriber`), the restriction emails, Web Push for users who turned it on, and
 * the inbox routes' service (mark read, mark all read, unread counts). The rows live in an
 * in-memory repository; names, titles, transactions and the facts the texts need come from fakes.
 */
import { randomUUID } from 'node:crypto';
import type { RestrictionScope } from '@karketplace/contracts';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Principal } from '../../src/common/auth/auth.decorators.js';
import type { DomainEventMap, DomainEventName } from '../../src/common/events/domain-events.js';
import { EventBus } from '../../src/common/events/event-bus.js';
import { APP_CONFIG, type AppConfig } from '../../src/config/config.schema.js';
import {
	EmailSender,
	type EmailMessage
} from '../../src/infrastructure/email/email-sender.port.js';
import { PushSender, type PushMessage } from '../../src/infrastructure/push/push-sender.port.js';
import { ConversationQueryService } from '../../src/modules/conversations/conversation-query.service.js';
import { ExchangeQueryService } from '../../src/modules/exchange/exchange-query.service.js';
import { ListingsService } from '../../src/modules/listings/listings.service.js';
import { NotificationFacts } from '../../src/modules/notifications/notification-rules.js';
import {
	NotificationSources,
	type MessageFacts,
	type RestrictionFacts
} from '../../src/modules/notifications/notification-sources.js';
import {
	NotificationPreferenceRepository,
	NotificationRepository,
	type NotificationDraft,
	type NotificationRecord
} from '../../src/modules/notifications/notification.repository.js';
import { NotificationsService } from '../../src/modules/notifications/notifications.service.js';
import { NotificationsSubscriber } from '../../src/modules/notifications/notifications.subscriber.js';
import { RequestsService } from '../../src/modules/requests/requests.service.js';
import { UsersService } from '../../src/modules/users/users.service.js';
import { failure, MemoryPrisma, startMemoryApp, type MemoryApp } from './support/memory-app.js';

class MemoryNotifications extends NotificationRepository {
	rows: NotificationRecord[] = [];

	async createMany(drafts: readonly NotificationDraft[]): Promise<NotificationRecord[]> {
		const created = drafts.map((d) => ({
			id: randomUUID(),
			...d,
			createdAt: new Date(),
			readAt: null
		}));
		this.rows.push(...created);
		return created;
	}

	page(): never {
		throw new Error('not used here');
	}

	async findForRecipient(id: string, recipientId: string) {
		return this.rows.find((n) => n.id === id && n.recipientId === recipientId) ?? null;
	}

	async markRead(id: string, recipientId: string, at: Date): Promise<boolean> {
		const row = this.rows.find((n) => n.id === id && n.recipientId === recipientId && !n.readAt);
		if (row) row.readAt = at;
		return Boolean(row);
	}

	async markAllRead(recipientId: string, at: Date, href?: string): Promise<number> {
		const rows = this.rows.filter(
			(n) => n.recipientId === recipientId && !n.readAt && (!href || n.href === href)
		);
		for (const row of rows) row.readAt = at;
		return rows.length;
	}

	async countUnread(recipientId: string): Promise<number> {
		return this.rows.filter((n) => n.recipientId === recipientId && !n.readAt).length;
	}
}

class MemoryPreferences extends NotificationPreferenceRepository {
	readonly webPushOf = new Map<string, boolean>();

	async webPush(userId: string): Promise<boolean | null> {
		return this.webPushOf.get(userId) ?? null;
	}

	async setWebPush(userId: string, webPush: boolean): Promise<boolean> {
		this.webPushOf.set(userId, webPush);
		return webPush;
	}
}

class FakeSources extends NotificationSources {
	readonly messages = new Map<string, MessageFacts>();
	readonly times = new Map<string, Date>();
	readonly ratings = new Map<string, number>();
	readonly restrictions = new Map<string, RestrictionFacts>();

	async message(id: string) {
		return this.messages.get(id) ?? null;
	}

	async arrangementTime(id: string) {
		return this.times.get(id) ?? null;
	}

	async reviewRating(id: string) {
		return this.ratings.get(id) ?? null;
	}

	async restriction(id: string) {
		return this.restrictions.get(id) ?? null;
	}
}

class RecordingEmail extends EmailSender {
	readonly sent: EmailMessage[] = [];

	async send(message: EmailMessage): Promise<void> {
		this.sent.push(message);
	}
}

class RecordingPush extends PushSender {
	readonly sent: { userId: string; message: PushMessage }[] = [];

	async send(userId: string, message: PushMessage): Promise<void> {
		this.sent.push({ userId, message });
	}
}

const users = new Map([
	['kim', { id: 'kim', displayName: 'Kim Student', email: 'kim@kaist.ac.kr' }],
	['owner', { id: 'owner', displayName: 'Park Owner', email: 'owner@kaist.ac.kr' }],
	['lee', { id: 'lee', displayName: 'Lee Student', email: 'lee@kaist.ac.kr' }]
]);
const listings = new Map([['l1', { id: 'l1', title: 'Desk lamp' }]]);
const requests = new Map<string, { id: string; title: string | null }>([
	['q1', { id: 'q1', title: 'Any rice cooker' }],
	['q2', { id: 'q2', title: null }]
]);
const transactions = new Map([
	['t1', { id: 't1', listingId: 'l1', cancelReason: null as string | null }],
	['t2', { id: 't2', listingId: 'l1', cancelReason: 'The listing was removed.' }]
]);
let unreadMessages = 0;

class EmptyDatabase extends MemoryPrisma {}

let app: MemoryApp;
let inbox: MemoryNotifications;
let preferences: MemoryPreferences;
let sources: FakeSources;
let email: RecordingEmail;
let push: RecordingPush;
let service: NotificationsService;

const lookup = <T>(rows: Map<string, T>) => ({
	findById: async (id: string) => rows.get(id) ?? null
});

beforeAll(async () => {
	inbox = new MemoryNotifications();
	preferences = new MemoryPreferences();
	sources = new FakeSources();
	email = new RecordingEmail();
	push = new RecordingPush();
	app = await startMemoryApp(new EmptyDatabase(), [
		NotificationsService,
		NotificationsSubscriber,
		NotificationFacts,
		{ provide: NotificationRepository, useValue: inbox },
		{ provide: NotificationPreferenceRepository, useValue: preferences },
		{ provide: NotificationSources, useValue: sources },
		{ provide: EmailSender, useValue: email },
		{ provide: PushSender, useValue: push },
		{ provide: UsersService, useValue: lookup(users) },
		{ provide: ListingsService, useValue: lookup(listings) },
		{ provide: RequestsService, useValue: lookup(requests) },
		{ provide: ExchangeQueryService, useValue: lookup(transactions) },
		{ provide: ConversationQueryService, useValue: { unreadTotalFor: async () => unreadMessages } }
	]);
	service = app.get(NotificationsService);
});

afterAll(async () => {
	await app.close();
});

beforeEach(() => {
	inbox.rows = [];
	preferences.webPushOf.clear();
	email.sent.length = 0;
	push.sent.length = 0;
	app.events.length = 0;
	unreadMessages = 0;
});

const me = (id: string) => ({ id, role: 'STUDENT', displayName: id, isAdmin: false }) as Principal;

function publish<N extends DomainEventName>(name: N, payload: DomainEventMap[N]) {
	return app.get(EventBus).publish(name, payload);
}

/** The inbox rows, without the generated id and timestamps. */
const rows = () =>
	inbox.rows.map(({ recipientId, type, title, body, href, resourceId }) => ({
		recipientId,
		type,
		title,
		body,
		href,
		resourceId
	}));

const eventNames = () => app.events.map((e) => e.name);

/** `kim` sends message `m1` to `owner` in `conversationId`. */
function messageToOwner(conversationId = 'c1', body = 'Is the lamp still available?') {
	sources.messages.set('m1', { senderId: 'kim', body });
	return publish('message.sent', {
		conversationId,
		messageId: 'm1',
		senderId: 'kim',
		recipientId: 'owner'
	});
}

describe('FR-MSG-04: the recipient of a message gets one inbox row for it', () => {
	it('writes MESSAGE with the sender’s name and the text, and announces it', async () => {
		await messageToOwner();

		expect(rows()).toEqual([
			{
				recipientId: 'owner',
				type: 'MESSAGE',
				title: 'New message',
				body: 'Kim Student: Is the lamp still available?',
				href: '/conversations/c1',
				resourceId: 'c1'
			}
		]);
		expect(app.events.at(-1)).toMatchObject({
			name: 'notification.created',
			payload: { recipientId: 'owner', type: 'MESSAGE', notificationId: inbox.rows[0]!.id }
		});
	});

	it('writes nothing when the message is gone by the time the event is handled', async () => {
		await publish('message.sent', {
			conversationId: 'c1',
			messageId: 'missing',
			senderId: 'kim',
			recipientId: 'owner'
		});

		expect(inbox.rows).toEqual([]);
		expect(eventNames()).not.toContain('notification.created');
	});

	it('sends a Web Push with no private text, only to users who turned it on', async () => {
		await preferences.setWebPush('owner', true);
		await preferences.setWebPush('kim', false);

		await messageToOwner('c1', 'My phone number is 010-0000-0000');
		await publish('message.sent', {
			conversationId: 'c1',
			messageId: 'm1',
			senderId: 'owner',
			recipientId: 'kim'
		});

		expect(push.sent).toEqual([
			{
				userId: 'owner',
				message: {
					title: 'Karketplace',
					body: 'You have a new notification.',
					href: '/notifications'
				}
			}
		]);
	});

	it('reading a conversation marks its rows read, and only its rows', async () => {
		await messageToOwner('c1');
		await messageToOwner('c1');
		await messageToOwner('c2');
		app.events.length = 0;

		await publish('conversation.read', {
			conversationId: 'c1',
			userId: 'owner',
			messagesChanged: false
		});

		expect(inbox.rows.map((n) => [n.href, n.readAt !== null])).toEqual([
			['/conversations/c1', true],
			['/conversations/c1', true],
			['/conversations/c2', false]
		]);
		expect(await service.unreadCounts(me('owner'))).toEqual({ notifications: 1, messages: 0 });
		expect(eventNames()).toContain('notifications.read');
	});

	it('announces notifications.read on a conversation read only when something changed', async () => {
		await publish('conversation.read', {
			conversationId: 'c9',
			userId: 'owner',
			messagesChanged: false
		});
		expect(eventNames()).not.toContain('notifications.read');

		await publish('conversation.read', {
			conversationId: 'c9',
			userId: 'owner',
			messagesChanged: true
		});
		expect(eventNames()).toContain('notifications.read');
	});
});

describe('FR-REQ-04, FR-REQ-08: a requester hears about each response and about expiry', () => {
	it('names the responder and the request, or says “your request” when it has no title', async () => {
		const response = { conversationId: 'c3', messageId: 'm3', responderId: 'kim' };

		await publish('request.responded', {
			...response,
			requestId: 'q1',
			requesterId: 'lee',
			conversationCreated: true
		});
		await publish('request.responded', {
			...response,
			requestId: 'q2',
			requesterId: 'lee',
			conversationCreated: false
		});

		expect(rows().map((r) => [r.recipientId, r.type, r.body, r.href])).toEqual([
			[
				'lee',
				'REQUEST_RESPONSE',
				'Kim Student responded to “Any rice cooker”.',
				'/conversations/c3'
			],
			['lee', 'REQUEST_RESPONSE', 'Kim Student responded to “your request”.', '/conversations/c3']
		]);
	});

	it('tells the requester when their request expired', async () => {
		await publish('request.expired', { requestId: 'q1', requesterId: 'lee' });

		expect(rows()).toEqual([
			{
				recipientId: 'lee',
				type: 'REQUEST_EXPIRED',
				title: 'Request expired',
				body: '“Any rice cooker” passed its deadline and was canceled.',
				href: '/requests/q1',
				resourceId: 'q1'
			}
		]);
	});
});

describe('FR-EX-04: participants hear about proposals and confirmed or changed arrangements', () => {
	const exchange = { transactionId: 't1', conversationId: 'c1', arrangementId: 'a1' };

	it('tells only the recipient of a proposal, and marks a change as such', async () => {
		await publish('exchange.proposed', {
			...exchange,
			proposerId: 'kim',
			recipientId: 'owner',
			isChange: false
		});
		await publish('exchange.proposed', {
			...exchange,
			proposerId: 'owner',
			recipientId: 'kim',
			isChange: true
		});

		expect(rows().map((r) => [r.recipientId, r.type, r.title, r.body, r.href])).toEqual([
			[
				'owner',
				'PROPOSAL',
				'New meeting proposal',
				'Kim Student proposed a time for “Desk lamp”.',
				'/conversations/c1'
			],
			[
				'kim',
				'PROPOSAL',
				'Meeting change proposed',
				'Park Owner proposed a time for “Desk lamp”.',
				'/conversations/c1'
			]
		]);
	});

	it('tells both participants of a confirmed arrangement, with the time in Korean time', async () => {
		sources.times.set('a1', new Date('2026-12-04T06:30:00Z'));

		await publish('exchange.accepted', {
			...exchange,
			listingId: 'l1',
			acceptedById: 'owner',
			participantIds: ['owner', 'kim'],
			isChange: false
		});

		expect(rows()).toEqual(
			['owner', 'kim'].map((recipientId) => ({
				recipientId,
				type: 'ARRANGEMENT_CONFIRMED',
				title: 'Exchange confirmed',
				body: '“Desk lamp” · Fri, Dec 4, 3:30 PM GMT+9',
				href: '/transactions/t1',
				resourceId: 't1'
			}))
		);
	});

	it('uses ARRANGEMENT_CHANGED for an accepted change', async () => {
		sources.times.set('a1', new Date('2026-12-04T06:30:00Z'));

		await publish('exchange.accepted', {
			...exchange,
			listingId: 'l1',
			acceptedById: 'kim',
			participantIds: ['owner', 'kim'],
			isChange: true
		});

		expect(rows().map((r) => [r.type, r.title])).toEqual([
			['ARRANGEMENT_CHANGED', 'Meeting details updated'],
			['ARRANGEMENT_CHANGED', 'Meeting details updated']
		]);
	});

	it('tells the proposer when the proposal is declined', async () => {
		await publish('exchange.rejected', {
			...exchange,
			rejectedById: 'owner',
			proposerId: 'kim',
			transactionCanceled: false
		});

		expect(rows().map((r) => [r.recipientId, r.type, r.body])).toEqual([
			['kim', 'TRANSACTION_CANCELED', 'Park Owner declined your proposed meeting.']
		]);
	});

	it('names who canceled, or gives the stored reason for a system cancel', async () => {
		const cancel = { conversationId: 'c1', listingId: 'l1', participantIds: ['owner', 'kim'] };
		await publish('transaction.canceled', {
			...cancel,
			transactionId: 't1',
			canceledById: 'kim',
			notifyUserIds: ['owner']
		});
		await publish('transaction.canceled', {
			...cancel,
			transactionId: 't2',
			canceledById: null,
			notifyUserIds: ['owner', 'kim']
		});

		expect(rows().map((r) => [r.recipientId, r.body, r.href])).toEqual([
			['owner', 'Kim Student canceled the exchange for “Desk lamp”.', '/transactions/t1'],
			['owner', 'The listing was removed. (“Desk lamp”)', '/conversations/c1'],
			['kim', 'The listing was removed. (“Desk lamp”)', '/conversations/c1']
		]);
	});

	it('asks the other side to confirm completion, then tells both it is complete', async () => {
		await publish('transaction.completionConfirmed', {
			transactionId: 't1',
			conversationId: 'c1',
			confirmerId: 'kim',
			otherId: 'owner'
		});
		await publish('transaction.completed', {
			transactionId: 't1',
			conversationId: 'c1',
			listingId: 'l1',
			participantIds: ['owner', 'kim']
		});

		expect(rows().map((r) => [r.recipientId, r.type])).toEqual([
			['owner', 'COMPLETION_REQUESTED'],
			['owner', 'TRANSACTION_COMPLETED'],
			['kim', 'TRANSACTION_COMPLETED']
		]);
	});
});

describe('FR-REV-03, FR-REV-05: the reviewee hears about a review and is linked to the profile', () => {
	it('gives the rating with the right plural and links to the public profile', async () => {
		sources.ratings.set('r1', 1);
		sources.ratings.set('r2', 5);
		const review = { transactionId: 't1' };

		await publish('review.created', {
			...review,
			reviewId: 'r1',
			reviewerId: 'kim',
			revieweeId: 'owner'
		});
		await publish('review.created', {
			...review,
			reviewId: 'r2',
			reviewerId: 'owner',
			revieweeId: 'kim'
		});

		expect(rows().map((r) => [r.recipientId, r.body, r.href])).toEqual([
			['owner', 'Kim Student rated your exchange 1 star.', '/users/owner'],
			['kim', 'Park Owner rated your exchange 5 stars.', '/users/kim']
		]);
	});
});

describe('FR-MOD-04, FR-MOD-05, FR-MOD-06: moderation outcomes reach the people concerned', () => {
	const restriction = (scope: RestrictionScope, days: number | null): RestrictionFacts => {
		const startsAt = new Date('2026-12-01T00:00:00Z');
		return {
			userId: 'kim',
			scope,
			reason: 'Spam listings',
			startsAt,
			endsAt: days === null ? null : new Date(startsAt.getTime() + days * 86_400_000)
		};
	};
	const restricted = (restrictionId: string, scope: RestrictionScope) =>
		publish('user.restricted', {
			restrictionId,
			userId: 'kim',
			reportId: null,
			scope,
			endsAt: null
		});

	it('writes ACCOUNT_RESTRICTED and emails the user the scope, duration and reason', async () => {
		sources.restrictions.set('x1', restriction('POST_CONTENT', 7));
		const config = app.get<AppConfig>(APP_CONFIG as never);

		await restricted('x1', 'POST_CONTENT');

		expect(rows()).toEqual([
			{
				recipientId: 'kim',
				type: 'ACCOUNT_RESTRICTED',
				title: 'Account restriction',
				body: 'Posting listings and requests restricted for 7 days. Reason: Spam listings',
				href: '/notifications',
				resourceId: 'x1'
			}
		]);
		expect(email.sent).toHaveLength(1);
		expect(email.sent[0]).toMatchObject({
			to: 'kim@kaist.ac.kr',
			subject: 'Your Karketplace account has been restricted'
		});
		expect(email.sent[0]!.text).toContain('Restricted: Posting listings and requests');
		expect(email.sent[0]!.text).toContain('Reason: Spam listings');
		expect(email.sent[0]!.text).toContain(`${config.appOrigin}/notifications`);
	});

	it('says “until an administrator lifts it” for a permanent restriction', async () => {
		sources.restrictions.set('x2', restriction('ALL', null));

		await restricted('x2', 'ALL');

		expect(rows()[0]!.body).toBe(
			'All student actions restricted until an administrator lifts it. Reason: Spam listings'
		);
		expect(email.sent[0]!.text).toContain('Duration: until an administrator lifts it');
	});

	it('writes a row and sends an email when a restriction is lifted', async () => {
		sources.restrictions.set('x1', restriction('COMMUNICATE', 3));

		await publish('user.restrictionLifted', { restrictionId: 'x1', userId: 'kim', reportId: null });

		expect(rows().map((r) => r.body)).toEqual(['Messaging and responding is available again.']);
		expect(email.sent.map((m) => m.subject)).toEqual([
			'A restriction on your Karketplace account was lifted'
		]);
	});

	it('tells the owner of removed content and the reporter of a resolved report', async () => {
		await publish('content.removed', {
			reportId: 'p1',
			targetType: 'LISTING',
			targetId: 'l1',
			ownerId: 'owner'
		});
		await publish('report.resolved', { reportId: 'p1', reporterId: 'lee' });

		expect(rows().map((r) => [r.recipientId, r.type, r.body])).toEqual([
			['owner', 'CONTENT_REMOVED', '“Desk lamp” was removed by an administrator.'],
			[
				'lee',
				'REPORT_RESOLVED',
				'An administrator reviewed your report. Thank you for keeping Karketplace safe.'
			]
		]);
	});
});

describe('FR-MSG-04, NFR-SEC-03: the inbox marks notifications read for their recipient only', () => {
	async function notifyOwner() {
		await messageToOwner();
		return inbox.rows.at(-1)!;
	}

	it('marks one notification read once, announcing the change once', async () => {
		const row = await notifyOwner();
		app.events.length = 0;

		await service.markRead(me('owner'), row.id);
		const firstReadAt = row.readAt;
		await service.markRead(me('owner'), row.id);

		expect(firstReadAt).not.toBeNull();
		expect(row.readAt).toBe(firstReadAt);
		expect(eventNames()).toEqual(['notifications.read']);
	});

	it('answers NOT_FOUND for another user’s notification and leaves it unread', async () => {
		const row = await notifyOwner();

		expect(await failure(service.markRead(me('kim'), row.id))).toMatchObject({
			code: 'NOT_FOUND',
			message: 'This notification does not exist.'
		});
		expect(row.readAt).toBeNull();
	});

	it('marks all of the caller’s notifications read, announcing only when some were unread', async () => {
		await notifyOwner();
		await notifyOwner();
		unreadMessages = 4;
		app.events.length = 0;

		await service.markAllRead(me('owner'));
		await service.markAllRead(me('owner'));

		expect(await service.unreadCounts(me('owner'))).toEqual({ notifications: 0, messages: 4 });
		expect(eventNames()).toEqual(['notifications.read']);
	});

	it('keeps Web Push off until the user turns it on', async () => {
		expect(await service.preferencesOf(me('kim'))).toEqual({ webPush: false });
		expect(await service.updatePreferences(me('kim'), { webPush: true })).toEqual({
			webPush: true
		});
		expect(await service.preferencesOf(me('kim'))).toEqual({ webPush: true });
	});
});
