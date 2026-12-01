/**
 * Retried sends on PostgreSQL (SDD 5.7.3). A client sends each message with a `clientMessageId`
 * and repeats it when it retries; `MessageService.send` takes the conversation row lock and
 * returns the sender's earlier message for a repeated id, and the unique index on
 * `(conversationId, clientMessageId)` is the last guard. The unit suites cannot show this: their
 * in-memory repositories neither lock nor run concurrently.
 *
 * `send` runs in a Nest application context with the real `@Transactional()`, event bus and
 * Prisma repositories. The conversation query service is reduced to the participant check with no
 * lock; locks are covered by the unit suites.
 */
import { randomUUID } from 'node:crypto';
import type { DynamicModule, INestApplicationContext } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { ClsPluginTransactional } from '@nestjs-cls/transactional';
import { TransactionalAdapterPrisma } from '@nestjs-cls/transactional-adapter-prisma';
import { ClsModule } from 'nestjs-cls';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Principal } from '../../src/common/auth/auth.decorators.js';
import { AppError } from '../../src/common/errors/app-error.js';
import type { DomainEvent } from '../../src/common/events/domain-events.js';
import { EventBus } from '../../src/common/events/event-bus.js';
import { PrismaService } from '../../src/common/persistence/prisma.service.js';
import { ConversationQueryService } from '../../src/modules/conversations/conversation-query.service.js';
import {
	ConversationRepository,
	MessageRepository
} from '../../src/modules/conversations/conversation.repository.js';
import { MessageService } from '../../src/modules/conversations/message.service.js';
import {
	PrismaConversationRepository,
	PrismaMessageRepository
} from '../../src/modules/conversations/prisma-conversation.repository.js';
import { createClient, createListing, createUser, hostFor, resetDatabase } from './db.js';

const db = createClient();
const conversations = new PrismaConversationRepository(hostFor(db));
let app: INestApplicationContext;
let messages: MessageService;
const events: DomainEvent[] = [];

beforeAll(async () => {
	const database: DynamicModule = {
		module: class TestDatabaseModule {},
		providers: [{ provide: PrismaService, useValue: db }],
		exports: [PrismaService]
	};
	const root: DynamicModule = {
		module: class MessageRetryModule {},
		imports: [
			ClsModule.forRoot({
				global: true,
				plugins: [
					new ClsPluginTransactional({
						imports: [database],
						adapter: new TransactionalAdapterPrisma({
							prismaInjectionToken: PrismaService,
							sqlFlavor: 'postgresql'
						})
					})
				]
			})
		],
		providers: [
			EventBus,
			MessageService,
			{ provide: ConversationRepository, useClass: PrismaConversationRepository },
			{ provide: MessageRepository, useClass: PrismaMessageRepository },
			{
				provide: ConversationQueryService,
				inject: [ConversationRepository],
				useFactory: (repository: ConversationRepository) => ({
					assertParticipant: async (id: string, userId: string) => {
						const c = await repository.findById(id);
						if (!c || (c.ownerId !== userId && c.counterpartId !== userId)) {
							throw new Error('not a participant');
						}
						return c;
					},
					lockFor: async () => null
				})
			}
		]
	};
	app = await NestFactory.createApplicationContext(root, { logger: false });
	app.get(EventBus).subscribeAll((event) => {
		events.push(event);
	});
	messages = app.get(MessageService);
});

afterAll(async () => {
	await app.close();
	await db.$disconnect();
});

beforeEach(async () => {
	await resetDatabase(db);
	events.length = 0;
});

const student = (id: string): Principal =>
	({ id, role: 'STUDENT', displayName: id, isAdmin: false }) as Principal;

/** A buyer's conversation on a seller's listing. */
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
	return { seller: student(seller.id), buyer: student(buyer.id), conversation };
}

const stored = (conversationId: string) =>
	db.message.findMany({ where: { conversationId }, orderBy: { seq: 'asc' } });

const lastSeq = async (conversationId: string) =>
	(await conversations.findById(conversationId))?.lastSeq;

const sentEvents = () => events.filter((e) => e.name === 'message.sent');

describe('FR-MSG-02 (SDD 5.7.3): a retried send stores its message once', () => {
	it('returns the first message for a retry with the same clientMessageId, announcing it once', async () => {
		const { buyer, conversation } = await conversationOnListing();
		const clientMessageId = randomUUID();

		const first = await messages.send(buyer, conversation.id, 'Is it free?', clientMessageId);
		const retry = await messages.send(buyer, conversation.id, 'Is it free?', clientMessageId);

		expect((await stored(conversation.id)).map((m) => [m.seq, m.body])).toEqual([
			[1, 'Is it free?']
		]);
		expect(await lastSeq(conversation.id)).toBe(1);
		expect(retry).toEqual(first);
		expect(sentEvents()).toHaveLength(1);
	});

	it('stores one message and one seq when five retries of it arrive at once', async () => {
		const { buyer, conversation } = await conversationOnListing();
		const clientMessageId = randomUUID();

		const results = await Promise.all(
			Array.from({ length: 5 }, () =>
				messages.send(buyer, conversation.id, 'Is it free?', clientMessageId)
			)
		);

		const rows = await stored(conversation.id);
		expect(rows.map((m) => m.seq)).toEqual([1]);
		expect(await lastSeq(conversation.id)).toBe(1);
		expect(new Set(results.map((m) => m.id))).toEqual(new Set([rows[0]!.id]));
		expect(sentEvents()).toHaveLength(1);
	});

	it('treats an id in capitals as the same id', async () => {
		const { buyer, conversation } = await conversationOnListing();
		const clientMessageId = randomUUID();

		const first = await messages.send(buyer, conversation.id, 'Hi', clientMessageId);
		const retry = await messages.send(buyer, conversation.id, 'Hi', clientMessageId.toUpperCase());

		expect(retry.id).toBe(first.id);
		expect(await stored(conversation.id)).toHaveLength(1);
	});

	it('stores messages with different ids, or with none, separately', async () => {
		const { buyer, conversation } = await conversationOnListing();

		await messages.send(buyer, conversation.id, 'one', randomUUID());
		await messages.send(buyer, conversation.id, 'two', randomUUID());
		await messages.send(buyer, conversation.id, 'three');
		await messages.send(buyer, conversation.id, 'three');

		expect((await stored(conversation.id)).map((m) => [m.seq, m.body])).toEqual([
			[1, 'one'],
			[2, 'two'],
			[3, 'three'],
			[4, 'three']
		]);
		expect(sentEvents()).toHaveLength(4);
	});

	it('refuses the other participant’s message under an id already used, storing nothing', async () => {
		const { seller, buyer, conversation } = await conversationOnListing();
		const clientMessageId = randomUUID();
		await messages.send(buyer, conversation.id, 'one', clientMessageId);

		const error = await messages
			.send(seller, conversation.id, 'two', clientMessageId)
			.catch((e: unknown) => e);

		expect(error).toBeInstanceOf(AppError);
		expect(error).toMatchObject({ code: 'CONFLICT', message: 'Use a new message identifier.' });
		expect((await stored(conversation.id)).map((m) => m.body)).toEqual(['one']);
		expect(await lastSeq(conversation.id)).toBe(1);
	});

	it('lets the unique index refuse a second row with the same id, whatever the service does', async () => {
		const { buyer, conversation } = await conversationOnListing();
		const clientMessageId = randomUUID();
		const row = (seq: number) => ({
			conversationId: conversation.id,
			seq,
			senderId: buyer.id,
			body: 'x',
			clientMessageId
		});
		await db.message.create({ data: row(1) });

		await expect(db.message.create({ data: row(2) })).rejects.toMatchObject({ code: 'P2002' });
	});
});
