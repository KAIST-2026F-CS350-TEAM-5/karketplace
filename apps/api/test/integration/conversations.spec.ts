/**
 * The conversation repositories on PostgreSQL: what the unit suites cannot show because their
 * in-memory stand-ins neither lock nor run SQL. Message order under concurrent sends (the row lock
 * of `allocateSeq`), the unread queries, read positions, and concurrent opens of one conversation
 * (the advisory lock of `lockOpening`).
 */
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { MessageService } from '../../src/modules/conversations/message.service.js';
import {
	PrismaConversationRepository,
	PrismaMessageRepository
} from '../../src/modules/conversations/prisma-conversation.repository.js';
import type { PrismaClient } from '../../src/generated/prisma/client.js';
import { createClient, createListing, createUser, hostFor, resetDatabase } from './db.js';

const db = createClient();
const conversations = new PrismaConversationRepository(hostFor(db));
const messages = new PrismaMessageRepository(hostFor(db));

afterAll(async () => {
	await db.$disconnect();
});

beforeEach(async () => {
	await resetDatabase(db);
});

/** A seller with a listing and a buyer's conversation on it. */
async function conversationOnListing() {
	const seller = await createUser(db, 'seller');
	const buyer = await createUser(db, 'buyer');
	const listing = await createListing(db, seller.id);
	const conversation = await conversations.create({
		subject: { listingId: listing.id },
		ownerId: seller.id,
		counterpartId: buyer.id,
		openedBy: buyer.id,
		now: new Date()
	});
	return { seller, buyer, listing, conversation };
}

/** `MessageService.append` in a database transaction of its own, over the real repositories. */
function append(conversationId: string, senderId: string | null, body: string) {
	return db.$transaction((tx) =>
		new MessageService(
			new PrismaConversationRepository(hostFor(tx)),
			new PrismaMessageRepository(hostFor(tx)),
			null as never, // the query service: `append` does not use it
			null as never // the event bus: `append` does not use it
		).append(conversationId, senderId, body)
	);
}

describe('FR-MSG-02: messages keep one order per conversation, even when sent at once', () => {
	it('numbers messages 1, 2, 3 in the order they are sent', async () => {
		const { seller, buyer, conversation } = await conversationOnListing();
		await append(conversation.id, buyer.id, 'Is it still available?');
		await append(conversation.id, seller.id, 'Yes.');
		await append(conversation.id, buyer.id, 'Great.');

		expect(
			(await messages.findByConversation(conversation.id)).map((m) => [m.seq, m.body])
		).toEqual([
			[1, 'Is it still available?'],
			[2, 'Yes.'],
			[3, 'Great.']
		]);
		expect(await conversations.findById(conversation.id)).toMatchObject({
			lastSeq: 3,
			lastMessageAt: expect.any(Date)
		});
	});

	it('gives each of 20 simultaneous messages its own seq, 1 to 20 without gaps', async () => {
		const { buyer, conversation } = await conversationOnListing();

		await Promise.all(
			Array.from({ length: 20 }, (_, i) => append(conversation.id, buyer.id, `message ${i}`))
		);

		const stored = await messages.findByConversation(conversation.id);
		expect(stored.map((m) => m.seq)).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
		expect((await conversations.findById(conversation.id))?.lastSeq).toBe(20);
	});

	it('returns the latest message of each conversation in one call', async () => {
		const first = await conversationOnListing();
		const other = await createUser(db, 'other');
		const second = await conversations.create({
			subject: { listingId: first.listing.id },
			ownerId: first.seller.id,
			counterpartId: other.id,
			openedBy: other.id,
			now: new Date()
		});
		await append(first.conversation.id, first.buyer.id, 'one');
		await append(first.conversation.id, first.seller.id, 'two');
		const rows = [
			(await conversations.findById(first.conversation.id))!,
			(await conversations.findById(second.id))!
		];

		const last = await messages.lastOf(rows);
		expect(last.get(first.conversation.id)?.body).toBe('two');
		expect(last.has(second.id)).toBe(false);
	});
});

describe('FR-MSG-04: unread counts follow each participant’s read position', () => {
	it('counts the other side’s messages, never the reader’s own, until the conversation is read', async () => {
		const { seller, buyer, conversation } = await conversationOnListing();
		await append(conversation.id, buyer.id, 'one');
		await append(conversation.id, buyer.id, 'two');

		expect(await conversations.unreadTotal(seller.id)).toBe(2);
		expect(await conversations.unreadCounts(seller.id, [conversation.id])).toEqual(
			new Map([[conversation.id, 2]])
		);
		expect(await conversations.unreadTotal(buyer.id)).toBe(0);

		expect(await conversations.markRead(conversation.id, seller.id, new Date())).toBe(true);
		expect(await conversations.unreadTotal(seller.id)).toBe(0);
		expect(await conversations.markRead(conversation.id, seller.id, new Date())).toBe(false);
	});

	it('counts a system message as unread for both participants', async () => {
		const { seller, buyer, conversation } = await conversationOnListing();
		await append(conversation.id, null, 'The exchange was completed.');

		expect(await conversations.unreadTotal(seller.id)).toBe(1);
		expect(await conversations.unreadTotal(buyer.id)).toBe(1);
	});

	it('sums the unread messages over all of a user’s conversations', async () => {
		const { seller, buyer, listing, conversation } = await conversationOnListing();
		const other = await createUser(db, 'other');
		const second = await conversations.create({
			subject: { listingId: listing.id },
			ownerId: seller.id,
			counterpartId: other.id,
			openedBy: other.id,
			now: new Date()
		});
		await append(conversation.id, buyer.id, 'from buyer');
		await append(second.id, other.id, 'from other 1');
		await append(second.id, other.id, 'from other 2');

		expect(await conversations.unreadTotal(seller.id)).toBe(3);
		expect(await conversations.unreadCounts(seller.id, [conversation.id, second.id])).toEqual(
			new Map([
				[conversation.id, 1],
				[second.id, 2]
			])
		);
		expect(await conversations.unreadCounts(seller.id, [])).toEqual(new Map());
	});

	it('never moves a read position back', async () => {
		const { seller, buyer, conversation } = await conversationOnListing();
		for (const body of ['one', 'two', 'three']) await append(conversation.id, buyer.id, body);
		await conversations.markRead(conversation.id, seller.id, new Date());

		await conversations.advanceRead(conversation.id, seller.id, 1, new Date());

		const participant = await db.conversationParticipant.findUnique({
			where: { conversationId_userId: { conversationId: conversation.id, userId: seller.id } }
		});
		expect(participant?.lastReadSeq).toBe(3);
		expect(await conversations.unreadTotal(seller.id)).toBe(0);
	});
});

describe('FR-MSG-01: simultaneous opens by one student create one conversation', () => {
	/** The service's open sequence: lock, look again, create if still missing. */
	function open(client: PrismaClient, listingId: string, ownerId: string, counterpartId: string) {
		return client.$transaction(async (tx) => {
			const repository = new PrismaConversationRepository(hostFor(tx));
			const subject = { listingId };
			await repository.lockOpening(subject, counterpartId);
			const existing = await repository.findBySubjectAndCounterpart(subject, counterpartId);
			return (
				existing ??
				(await repository.create({
					subject,
					ownerId,
					counterpartId,
					openedBy: counterpartId,
					now: new Date()
				}))
			);
		});
	}

	it('gives five concurrent opens the same conversation and stores two participant rows', async () => {
		const seller = await createUser(db, 'seller');
		const buyer = await createUser(db, 'buyer');
		const listing = await createListing(db, seller.id);

		const opened = await Promise.all(
			Array.from({ length: 5 }, () => open(db, listing.id, seller.id, buyer.id))
		);

		expect(new Set(opened.map((c) => c.id)).size).toBe(1);
		expect(await db.conversation.count({ where: { listingId: listing.id } })).toBe(1);
		expect(
			await db.conversationParticipant.count({ where: { conversationId: opened[0]!.id } })
		).toBe(2);
	});
});
