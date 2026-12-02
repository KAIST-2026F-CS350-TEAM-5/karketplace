/**
 * The conversation services (`ConversationsService`, `MessageService`, `ConversationQueryService`)
 * over the in-memory repositories of `support/conversations.ts`: opening and reusing a
 * conversation, request responses, message order and read positions, locks on sending, and the
 * list and detail views. How PostgreSQL keeps order and counts unread is not shown here.
 */
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Principal } from '../../src/common/auth/auth.decorators.js';
import { AppError } from '../../src/common/errors/app-error.js';
import { ConversationQueryService } from '../../src/modules/conversations/conversation-query.service.js';
import {
	CONVERSATION_MESSAGES,
	LOCK_MESSAGES
} from '../../src/modules/conversations/conversation.policy.js';
import { ConversationsService } from '../../src/modules/conversations/conversations.service.js';
import { MessageService } from '../../src/modules/conversations/message.service.js';
import { RestrictionPolicy } from '../../src/modules/users/restriction-policy.service.js';
import type { UserRecord } from '../../src/modules/users/user.repository.js';
import { startConversations, type Conversations } from './support/conversations.js';
import { failure, principalOf } from './support/memory-app.js';

let app: Conversations;
let service: ConversationsService;
let messages: MessageService;
let query: ConversationQueryService;
let owner: UserRecord;
let kim: Principal;
let lee: Principal;
let ownerMe: Principal;

beforeAll(async () => {
	app = await startConversations();
	service = app.get(ConversationsService);
	messages = app.get(MessageService);
	query = app.get(ConversationQueryService);
	owner = app.users.add({ email: 'owner@kaist.ac.kr', displayName: 'Park Owner' });
	ownerMe = principalOf(owner);
	kim = principalOf(app.users.add({ email: 'kim@kaist.ac.kr', displayName: 'Kim Student' }));
	lee = principalOf(app.users.add({ email: 'lee@kaist.ac.kr', displayName: 'Lee Student' }));
});

afterAll(async () => {
	await app.close();
});

beforeEach(() => {
	app.events.length = 0;
	app.requests.refuse = null;
});

/** The events delivered so far, without their timestamps. */
const delivered = () => app.events.map(({ name, payload }) => ({ name, payload }));

async function restrict(user: Principal, scope: 'COMMUNICATE' | 'TRANSACT' | 'ALL') {
	app.restrictions.add(user.id, { scope });
	await app.get(RestrictionPolicy).restrictionsChanged(user.id);
}

async function lift(user: Principal) {
	for (const row of app.restrictions.rows.filter((r) => r.userId === user.id))
		row.revokedAt = new Date();
	await app.get(RestrictionPolicy).restrictionsChanged(user.id);
}

/** A listing of the owner, and Kim's conversation on it. */
async function listingConversation() {
	const listing = app.listings.add(owner.id);
	const { conversationId } = await service.openListingConversation(kim, listing.id);
	return { listing, conversationId };
}

describe('FR-MSG-01: a student opens one conversation per listing with its owner', () => {
	it('creates an empty conversation with the opener read up to now and announces it', async () => {
		const listing = app.listings.add(owner.id);

		const opened = await service.openListingConversation(kim, listing.id);

		expect(opened.created).toBe(true);
		const row = app.conversations.rows.find((c) => c.id === opened.conversationId)!;
		expect(row).toMatchObject({
			listingId: listing.id,
			requestId: null,
			ownerId: owner.id,
			counterpartId: kim.id,
			lastSeq: 0
		});
		expect(app.conversations.participant(row.id, kim.id)?.lastReadAt).toBeInstanceOf(Date);
		expect(app.conversations.participant(row.id, owner.id)?.lastReadAt).toBeNull();
		expect(app.conversations.openingLocks).toContain(`{"listingId":"${listing.id}"}:${kim.id}`);
		expect(delivered()).toEqual([
			{
				name: 'conversation.opened',
				payload: { conversationId: row.id, ownerId: owner.id, counterpartId: kim.id }
			}
		]);
	});

	it('gives the same conversation back on a second open, even after the listing closed', async () => {
		const { listing, conversationId } = await listingConversation();
		app.events.length = 0;
		app.listings.rows.get(listing.id)!.status = 'REMOVED';

		expect(await service.openListingConversation(kim, listing.id)).toEqual({
			conversationId,
			created: false
		});
		expect(app.conversations.rows.filter((c) => c.listingId === listing.id)).toHaveLength(1);
		expect(app.events).toEqual([]);
	});

	it('opens a separate conversation for each interested student', async () => {
		const { listing, conversationId } = await listingConversation();
		const other = await service.openListingConversation(lee, listing.id);

		expect(other.created).toBe(true);
		expect(other.conversationId).not.toBe(conversationId);
	});

	it('refuses an unknown or malformed listing id with NOT_FOUND', async () => {
		for (const id of ['not-an-id', randomUUID()])
			expect(await failure(service.openListingConversation(kim, id))).toMatchObject({
				code: 'NOT_FOUND',
				message: CONVERSATION_MESSAGES.listingNotFound
			});
	});

	it('refuses the owner, a reserved listing and a closed one, and stores nothing', async () => {
		const before = app.conversations.rows.length;
		const own = app.listings.add(owner.id);
		const reserved = app.listings.add(owner.id, 'RESERVED');
		const completed = app.listings.add(owner.id, 'COMPLETED');

		expect(await failure(service.openListingConversation(ownerMe, own.id))).toMatchObject({
			code: 'FORBIDDEN',
			message: CONVERSATION_MESSAGES.ownListing
		});
		expect(await failure(service.openListingConversation(kim, reserved.id))).toMatchObject({
			code: 'CONFLICT',
			message: CONVERSATION_MESSAGES.listingReserved
		});
		expect(await failure(service.openListingConversation(kim, completed.id))).toMatchObject({
			code: 'CONFLICT',
			message: CONVERSATION_MESSAGES.listingUnavailable
		});
		expect(app.conversations.rows).toHaveLength(before);
		expect(app.events).toEqual([]);
	});
});

describe('BR-10: a messaging restriction blocks opening a conversation, from either side', () => {
	it('answers RESTRICTED to a restricted student and FORBIDDEN when the owner is restricted', async () => {
		const listing = app.listings.add(owner.id);
		await restrict(lee, 'COMMUNICATE');
		expect(await failure(service.openListingConversation(lee, listing.id))).toMatchObject({
			code: 'RESTRICTED'
		});
		await lift(lee);

		await restrict(ownerMe, 'ALL');
		expect(await failure(service.openListingConversation(lee, listing.id))).toMatchObject({
			code: 'FORBIDDEN',
			message: CONVERSATION_MESSAGES.ownerBlocked
		});
		await lift(ownerMe);
		expect(app.conversations.rows.some((c) => c.listingId === listing.id)).toBe(false);
	});
});

describe('FR-REQ-04: a response to a request opens or reuses the conversation with its first message', () => {
	it('creates the conversation and stores the message as seq 1, read by the responder', async () => {
		const request = app.requests.add(owner.id);

		const { conversationId } = await service.respondToRequest(kim, request.id, 'I have one.');

		const row = app.conversations.rows.find((c) => c.id === conversationId)!;
		expect(row).toMatchObject({
			requestId: request.id,
			ownerId: owner.id,
			counterpartId: kim.id,
			lastSeq: 1
		});
		const [message] = await app.messages.findByConversation(conversationId);
		expect(message).toMatchObject({ seq: 1, senderId: kim.id, body: 'I have one.' });
		expect(app.conversations.participant(conversationId, kim.id)?.lastReadSeq).toBe(1);
		expect(delivered()).toEqual([
			{
				name: 'request.responded',
				payload: {
					requestId: request.id,
					conversationId,
					messageId: message!.id,
					responderId: kim.id,
					requesterId: owner.id,
					conversationCreated: true
				}
			}
		]);
	});

	it('adds a second response to the same conversation', async () => {
		const request = app.requests.add(owner.id);
		const first = await service.respondToRequest(kim, request.id, 'I have one.');
		app.events.length = 0;

		const second = await service.respondToRequest(kim, request.id, 'Still available.');

		expect(second.conversationId).toBe(first.conversationId);
		expect((await app.messages.findByConversation(first.conversationId)).map((m) => m.seq)).toEqual(
			[1, 2]
		);
		expect(app.events[0]).toMatchObject({ payload: { conversationCreated: false } });
	});

	it('stores nothing when the request refuses the response', async () => {
		const request = app.requests.add(owner.id);
		app.requests.refuse = new AppError('CONFLICT', 'This request is closed.');
		const before = {
			conversations: app.conversations.rows.length,
			messages: app.messages.rows.length
		};

		expect(await failure(service.respondToRequest(kim, request.id, 'Hello'))).toMatchObject({
			code: 'CONFLICT'
		});
		expect(app.conversations.rows).toHaveLength(before.conversations);
		expect(app.messages.rows).toHaveLength(before.messages);
		expect(app.events).toEqual([]);
	});
});

describe('FR-MSG-02: messages are stored in order and counted unread for the other participant', () => {
	it('numbers messages 1, 2, 3 across both participants and announces each one', async () => {
		const { conversationId } = await listingConversation();
		app.events.length = 0;

		const a = await messages.send(kim, conversationId, 'Is it still available?');
		const b = await messages.send(ownerMe, conversationId, 'Yes.');
		const c = await messages.send(kim, conversationId, 'Great, tomorrow?');

		expect(
			(await app.messages.findByConversation(conversationId)).map((m) => [m.seq, m.body])
		).toEqual([
			[1, 'Is it still available?'],
			[2, 'Yes.'],
			[3, 'Great, tomorrow?']
		]);
		expect(a).toMatchObject({ conversationId, senderId: kim.id, body: 'Is it still available?' });
		expect(app.events.map((e) => e.payload)).toEqual([
			{ conversationId, messageId: a.id, senderId: kim.id, recipientId: owner.id },
			{ conversationId, messageId: b.id, senderId: owner.id, recipientId: kim.id },
			{ conversationId, messageId: c.id, senderId: kim.id, recipientId: owner.id }
		]);
		expect(app.events.every((e) => e.name === 'message.sent')).toBe(true);
	});

	it('returns a retry to its original sender without saving or announcing another message', async () => {
		const { conversationId } = await listingConversation();
		const clientMessageId = '89351bbf-6992-4cd9-bdb1-c667f50f9a5c';
		app.events.length = 0;

		const first = await messages.send(
			kim,
			conversationId,
			'Is it still available?',
			clientMessageId
		);
		expect(
			await messages.send(kim, conversationId, 'Is it still available?', clientMessageId)
		).toEqual(first);
		expect(
			await failure(messages.send(ownerMe, conversationId, 'Reply', clientMessageId))
		).toMatchObject({
			code: 'CONFLICT'
		});
		expect(await app.messages.findByConversation(conversationId)).toHaveLength(1);
		expect(app.events.map((event) => event.name)).toEqual(['message.sent']);
	});

	it('counts the other side’s messages unread until the reader marks the conversation read', async () => {
		const { conversationId } = await listingConversation();
		await messages.send(kim, conversationId, 'One');
		await messages.send(kim, conversationId, 'Two');

		expect(await app.conversations.unreadCounts(owner.id, [conversationId])).toEqual(
			new Map([[conversationId, 2]])
		);
		expect(await app.conversations.unreadCounts(kim.id, [conversationId])).toEqual(new Map());

		app.events.length = 0;
		expect(await service.markRead(ownerMe, conversationId)).toBe(true);
		expect(await service.markRead(ownerMe, conversationId)).toBe(false);
		expect(await app.conversations.unreadCounts(owner.id, [conversationId])).toEqual(new Map());
		expect(delivered()).toEqual([
			{
				name: 'conversation.read',
				payload: { conversationId, userId: owner.id, messagesChanged: true }
			},
			{
				name: 'conversation.read',
				payload: { conversationId, userId: owner.id, messagesChanged: false }
			}
		]);
	});

	it('preserves the actor of a system notice without changing its system sender', async () => {
		const { conversationId } = await listingConversation();
		const message = await messages.postSystemMessage(
			conversationId,
			'A meeting was proposed.',
			owner.id
		);
		expect(message).toMatchObject({ senderId: null, actorId: owner.id });
		const detail = await query.detail(conversationId, owner.id);
		expect(detail.messages.find((item) => item.id === message.id)).toMatchObject({
			senderId: null,
			actorId: owner.id
		});
	});

	it('posts a system message whatever the lock, unread for both participants', async () => {
		const { listing, conversationId } = await listingConversation();
		app.listings.rows.get(listing.id)!.status = 'COMPLETED';
		app.events.length = 0;

		const message = await messages.postSystemMessage(conversationId, 'The exchange was completed.');

		expect(message.senderId).toBeNull();
		expect(
			(await app.conversations.unreadCounts(owner.id, [conversationId])).get(conversationId)
		).toBe(1);
		expect(
			(await app.conversations.unreadCounts(kim.id, [conversationId])).get(conversationId)
		).toBe(1);
		expect(delivered()).toEqual([
			{
				name: 'message.systemPosted',
				payload: { conversationId, messageId: message.id, participantIds: [owner.id, kim.id] }
			}
		]);
	});
});

describe('NFR-SEC-03: only the two participants read or write a conversation', () => {
	it('answers NOT_FOUND to anyone else, with the same message as a missing conversation', async () => {
		const { conversationId } = await listingConversation();
		const expected = { code: 'NOT_FOUND', message: CONVERSATION_MESSAGES.notFound };

		expect(await failure(query.detail(conversationId, lee.id))).toMatchObject(expected);
		expect(await failure(messages.send(lee, conversationId, 'Hi'))).toMatchObject(expected);
		expect(await failure(service.markRead(lee, conversationId))).toMatchObject(expected);
		expect(await failure(query.detail(randomUUID(), kim.id))).toMatchObject(expected);
		expect(await app.messages.findByConversation(conversationId)).toEqual([]);
	});
});

describe('FR-MSG-06: a locked conversation keeps its history and refuses new messages', () => {
	it('refuses a message on a closed listing with CONFLICT and keeps what was said', async () => {
		const { listing, conversationId } = await listingConversation();
		await messages.send(kim, conversationId, 'Before');
		app.listings.rows.get(listing.id)!.status = 'REMOVED';
		app.events.length = 0;

		expect(await failure(messages.send(kim, conversationId, 'After'))).toEqual({
			code: 'CONFLICT',
			message: LOCK_MESSAGES.SUBJECT_INACTIVE,
			fieldErrors: undefined
		});
		expect((await query.detail(conversationId, kim.id)).messages.map((m) => m.body)).toEqual([
			'Before'
		]);
		expect(app.events).toEqual([]);
	});

	it('refuses a restricted sender with RESTRICTED, and the other side with CONFLICT', async () => {
		const { conversationId } = await listingConversation();
		await restrict(kim, 'COMMUNICATE');

		expect(await failure(messages.send(kim, conversationId, 'Hi'))).toMatchObject({
			code: 'RESTRICTED',
			message: LOCK_MESSAGES.SELF_RESTRICTED
		});
		expect(await failure(messages.send(ownerMe, conversationId, 'Hi'))).toMatchObject({
			code: 'CONFLICT',
			message: LOCK_MESSAGES.COUNTERPART_SUSPENDED
		});
		await lift(kim);
		expect(await messages.send(kim, conversationId, 'Hi again')).toMatchObject({
			body: 'Hi again'
		});
	});
});

describe('FR-MSG-03: a conversation shows the listing or request it is about', () => {
	it('shows the listing to both participants, its photo hidden from the counterpart once removed', async () => {
		const { listing, conversationId } = await listingConversation();
		expect((await query.detail(conversationId, kim.id)).subject).toEqual({
			kind: 'LISTING',
			listing
		});

		app.listings.rows.get(listing.id)!.status = 'REMOVED';
		const asOwner = await query.detail(conversationId, owner.id);
		const asKim = await query.detail(conversationId, kim.id);
		expect(asOwner.subject).toMatchObject({ listing: { imageUrl: listing.imageUrl } });
		expect(asKim.subject).toMatchObject({ listing: { imageUrl: null } });
		expect(asKim.lock).toBe('SUBJECT_INACTIVE');
	});

	it('shows the request of a request conversation', async () => {
		const request = app.requests.add(owner.id);
		const { conversationId } = await service.respondToRequest(kim, request.id, 'I have one.');

		const detail = await query.detail(conversationId, owner.id);
		expect(detail.subject).toEqual({ kind: 'REQUEST', request });
		expect(detail.transaction).toBeNull();
		expect(detail.canStartExchange).toBe(false);
	});
});

describe('NFR-SEC-04: participants are shown by id and display name only', () => {
	it('gives owner and counterpart as { id, displayName }', async () => {
		const { conversationId } = await listingConversation();
		const detail = await query.detail(conversationId, kim.id);

		expect(detail.owner).toEqual({ id: owner.id, displayName: 'Park Owner' });
		expect(detail.counterpart).toEqual({ id: kim.id, displayName: 'Kim Student' });
	});
});

describe('SDD 5.4.2: the conversation list puts the latest activity first, a page at a time', () => {
	it('lists the viewer’s conversations newest first with last message, unread count and lock', async () => {
		const viewer = principalOf(app.users.add({ email: 'choi@kaist.ac.kr', displayName: 'Choi' }));
		const older = app.listings.add(owner.id);
		const newer = app.listings.add(owner.id);
		const first = await service.openListingConversation(viewer, older.id);
		const second = await service.openListingConversation(viewer, newer.id);
		app.conversations.rows.find((c) => c.id === second.conversationId)!.updatedAt = new Date(
			Date.now() - 60_000
		);
		await messages.send(ownerMe, first.conversationId, 'Reply');
		app.listings.rows.get(newer.id)!.status = 'COMPLETED';

		const page = await query.page(viewer.id, 20, undefined);

		expect(page.items.map((c) => c.id)).toEqual([first.conversationId, second.conversationId]);
		expect(page.items[0]).toMatchObject({
			counterpart: { id: owner.id, displayName: 'Park Owner' },
			lastMessage: { body: 'Reply', senderId: owner.id },
			unreadCount: 1,
			readOnly: false
		});
		expect(page.items[1]).toMatchObject({ lastMessage: null, unreadCount: 0, readOnly: true });
		expect(page.nextCursor).toBeNull();
	});

	it('pages with a cursor, each conversation exactly once', async () => {
		const viewer = principalOf(app.users.add({ email: 'jung@kaist.ac.kr' }));
		for (let i = 0; i < 3; i += 1)
			await service.openListingConversation(viewer, app.listings.add(owner.id).id);

		const seen: string[] = [];
		let cursor: string | undefined;
		do {
			const page = await query.page(viewer.id, 2, cursor);
			seen.push(...page.items.map((c) => c.id));
			cursor = page.nextCursor ?? undefined;
		} while (cursor);
		expect(seen).toHaveLength(3);
		expect(new Set(seen).size).toBe(3);
	});
});
