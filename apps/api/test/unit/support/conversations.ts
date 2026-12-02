/**
 * The conversation services as the app wires them, over in-memory stand-ins for their two
 * repositories and for the listing and request services they read from. The stand-ins keep
 * the rules the repositories document (one conversation per subject and counterpart, `seq` from
 * `lastSeq + 1`, read positions that never move back, unread = later messages of the other side);
 * how PostgreSQL enforces them (advisory and row locks, the unread queries) is not shown here.
 * `startConversations` runs `@Transactional()` over an empty memory database (`memory-app.ts`).
 */
import { randomUUID } from 'node:crypto';
import type { Provider } from '@nestjs/common';
import type { ListingSnippet, ListingStatus, RequestSnippet } from '@karketplace/contracts';
import type { Principal } from '../../../src/common/auth/auth.decorators.js';
import { AppError } from '../../../src/common/errors/app-error.js';
import { decodeCursor, toPage, type SortKey } from '../../../src/common/persistence/pagination.js';
import { ConversationExchange } from '../../../src/modules/conversations/conversation-exchange.port.js';
import { ConversationQueryService } from '../../../src/modules/conversations/conversation-query.service.js';
import {
	ConversationRepository,
	MessageRepository,
	type ConversationRecord,
	type ConversationSubjectRef,
	type MessageRecord,
	type NewConversation,
	type NewMessage
} from '../../../src/modules/conversations/conversation.repository.js';
import { ConversationsService } from '../../../src/modules/conversations/conversations.service.js';
import { MessageService } from '../../../src/modules/conversations/message.service.js';
import type { ListingRecord } from '../../../src/modules/listings/listing.repository.js';
import { ListingsService } from '../../../src/modules/listings/listings.service.js';
import { RequestStateService } from '../../../src/modules/requests/request-state.service.js';
import { RequestsService } from '../../../src/modules/requests/requests.service.js';
import { accountFakes, accountProviders, type AccountFakes } from './accounts.js';
import { MemoryPrisma, startMemoryApp, type MemoryApp } from './memory-app.js';

const RECENT: readonly SortKey[] = [
	{ field: 'updatedAt', direction: 'desc', type: 'date' },
	{ field: 'id', direction: 'asc', type: 'uuid' }
];

const sameSubject = (c: ConversationRecord, subject: ConversationSubjectRef) =>
	'listingId' in subject ? c.listingId === subject.listingId : c.requestId === subject.requestId;

interface ParticipantRow {
	conversationId: string;
	userId: string;
	lastReadSeq: number;
	lastReadAt: Date | null;
}

/** `ConversationRepository` over arrays. `lockOpening` only records that it was asked. */
export class MemoryConversations extends ConversationRepository {
	readonly rows: ConversationRecord[] = [];
	readonly participants: ParticipantRow[] = [];
	readonly openingLocks: string[] = [];

	constructor(private readonly messages: MemoryMessages) {
		super();
	}

	async findById(id: string): Promise<ConversationRecord | null> {
		return this.rows.find((c) => c.id === id) ?? null;
	}

	async findBySubjectAndCounterpart(
		subject: ConversationSubjectRef,
		counterpartId: string
	): Promise<ConversationRecord | null> {
		return (
			this.rows.find((c) => sameSubject(c, subject) && c.counterpartId === counterpartId) ?? null
		);
	}

	async findBySubject(subject: ConversationSubjectRef): Promise<ConversationRecord[]> {
		return this.rows
			.filter((c) => sameSubject(c, subject))
			.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id));
	}

	async pageForUser(userId: string, limit: number, cursor: string | undefined) {
		const after = decodeCursor(cursor, RECENT);
		const mine = this.rows
			.filter((c) => c.ownerId === userId || c.counterpartId === userId)
			.sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime() || a.id.localeCompare(b.id));
		const start = after ? mine.findIndex((c) => c.id === after.at(-1)) + 1 : 0;
		return toPage(mine.slice(start), limit, RECENT);
	}

	async lockOpening(subject: ConversationSubjectRef, counterpartId: string): Promise<void> {
		this.openingLocks.push(`${JSON.stringify(subject)}:${counterpartId}`);
	}

	async create(input: NewConversation): Promise<ConversationRecord> {
		const { subject, ownerId, counterpartId, openedBy, now } = input;
		const conversation: ConversationRecord = {
			id: randomUUID(),
			listingId: 'listingId' in subject ? subject.listingId : null,
			requestId: 'requestId' in subject ? subject.requestId : null,
			ownerId,
			counterpartId,
			lastSeq: 0,
			lastMessageAt: null,
			createdAt: now,
			updatedAt: now
		};
		this.rows.push(conversation);
		for (const userId of [ownerId, counterpartId])
			this.participants.push({
				conversationId: conversation.id,
				userId,
				lastReadSeq: 0,
				lastReadAt: userId === openedBy ? now : null
			});
		return conversation;
	}

	async allocateSeq(conversationId: string, now: Date): Promise<number> {
		const conversation = this.rows.find((c) => c.id === conversationId)!;
		conversation.lastSeq += 1;
		conversation.lastMessageAt = now;
		conversation.updatedAt = now;
		return conversation.lastSeq;
	}

	async lockById(): Promise<void> {}

	participant(conversationId: string, userId: string): ParticipantRow | undefined {
		return this.participants.find(
			(p) => p.conversationId === conversationId && p.userId === userId
		);
	}

	async advanceRead(conversationId: string, userId: string, seq: number, now: Date): Promise<void> {
		const row = this.participant(conversationId, userId);
		if (row && row.lastReadSeq < seq) Object.assign(row, { lastReadSeq: seq, lastReadAt: now });
	}

	async markRead(conversationId: string, userId: string, now: Date): Promise<boolean> {
		const row = this.participant(conversationId, userId);
		const lastSeq = this.rows.find((c) => c.id === conversationId)?.lastSeq ?? 0;
		if (!row || row.lastReadSeq >= lastSeq) return false;
		Object.assign(row, { lastReadSeq: lastSeq, lastReadAt: now });
		return true;
	}

	private unreadIn(conversationId: string, userId: string): number {
		const read = this.participant(conversationId, userId)?.lastReadSeq ?? 0;
		return this.messages.rows.filter(
			(m) => m.conversationId === conversationId && m.seq > read && m.senderId !== userId
		).length;
	}

	async unreadCounts(userId: string, ids: readonly string[]): Promise<Map<string, number>> {
		return new Map(
			ids.flatMap((id) => {
				const unread = this.unreadIn(id, userId);
				return this.participant(id, userId) && unread > 0 ? [[id, unread] as const] : [];
			})
		);
	}

	async unreadTotal(userId: string): Promise<number> {
		return this.participants
			.filter((p) => p.userId === userId)
			.reduce((sum, p) => sum + this.unreadIn(p.conversationId, userId), 0);
	}
}

/** `MessageRepository` over an array. */
export class MemoryMessages extends MessageRepository {
	readonly rows: MessageRecord[] = [];

	async create(input: NewMessage): Promise<MessageRecord> {
		const message: MessageRecord = {
			id: randomUUID(),
			...input,
			clientMessageId: input.clientMessageId ?? null,
			actorId: input.actorId ?? null
		};
		this.rows.push(message);
		return message;
	}

	async findByClientMessageId(
		conversationId: string,
		clientMessageId: string
	): Promise<MessageRecord | null> {
		return (
			this.rows.find(
				(m) => m.conversationId === conversationId && m.clientMessageId === clientMessageId
			) ?? null
		);
	}

	async findByConversation(conversationId: string): Promise<MessageRecord[]> {
		return this.rows
			.filter((m) => m.conversationId === conversationId)
			.sort((a, b) => a.seq - b.seq);
	}

	async lastOf(conversations: readonly Pick<ConversationRecord, 'id' | 'lastSeq'>[]) {
		return new Map(
			conversations.flatMap((c) => {
				const last = this.rows.find((m) => m.conversationId === c.id && m.seq === c.lastSeq);
				return c.lastSeq > 0 && last ? [[c.id, last] as const] : [];
			})
		);
	}
}

/** The two listing reads the conversation services make. */
export class FakeListings {
	readonly rows = new Map<string, ListingSnippet>();

	add(ownerId: string, status: ListingStatus = 'AVAILABLE'): ListingSnippet {
		const snippet: ListingSnippet = {
			id: randomUUID(),
			title: 'Desk lamp',
			status,
			price: null,
			exchangeType: 'GIVEAWAY',
			imageUrl: '/api/v1/images/lamp',
			category: 'ELECTRONICS',
			ownerId
		};
		this.rows.set(snippet.id, snippet);
		return snippet;
	}

	async findById(id: string): Promise<ListingRecord | null> {
		const snippet = this.rows.get(id);
		return snippet
			? ({ id, ownerId: snippet.ownerId, status: snippet.status } as ListingRecord)
			: null;
	}

	async snippets(ids: readonly string[]): Promise<Map<string, ListingSnippet>> {
		return new Map(
			ids.flatMap((id) => (this.rows.has(id) ? [[id, this.rows.get(id)!] as const] : []))
		);
	}
}

/**
 * The request reads and the response lock. `lockForResponse` is tested with the request rules in
 * `requests.spec.ts`; here it returns the request, or throws what `refuse` was set to.
 */
export class FakeRequests {
	readonly rows = new Map<string, RequestSnippet>();
	refuse: AppError | null = null;

	add(requesterId: string): RequestSnippet {
		const snippet: RequestSnippet = {
			id: randomUUID(),
			title: 'Desk lamp wanted',
			description: 'Any lamp for a small desk.',
			status: 'ACTIVE',
			requesterId
		};
		this.rows.set(snippet.id, snippet);
		return snippet;
	}

	async snippets(ids: readonly string[]): Promise<Map<string, RequestSnippet>> {
		return new Map(
			ids.flatMap((id) => (this.rows.has(id) ? [[id, this.rows.get(id)!] as const] : []))
		);
	}

	async lockForResponse(requestId: string, _me: Principal) {
		if (this.refuse) throw this.refuse;
		const request = this.rows.get(requestId);
		if (!request) throw new AppError('NOT_FOUND', 'This request does not exist.');
		return { id: request.id, requesterId: request.requesterId, status: request.status };
	}
}

class EmptyDatabase extends MemoryPrisma {}

export interface ConversationFakes extends AccountFakes {
	database: MemoryPrisma;
	conversations: MemoryConversations;
	messages: MemoryMessages;
	listings: FakeListings;
	requests: FakeRequests;
}

export function conversationFakes(): ConversationFakes {
	const messages = new MemoryMessages();
	return {
		...accountFakes(),
		database: new EmptyDatabase(),
		messages,
		conversations: new MemoryConversations(messages),
		listings: new FakeListings(),
		requests: new FakeRequests()
	};
}

/** The conversation services, as `ConversationsModule` binds them, over `fakes`. */
export function conversationProviders(fakes: ConversationFakes): Provider[] {
	return [
		...accountProviders(fakes),
		{ provide: ConversationRepository, useValue: fakes.conversations },
		{ provide: MessageRepository, useValue: fakes.messages },
		{ provide: ListingsService, useValue: fakes.listings },
		{ provide: RequestsService, useValue: fakes.requests },
		{ provide: RequestStateService, useValue: fakes.requests },
		ConversationExchange,
		ConversationQueryService,
		ConversationsService,
		MessageService
	];
}

export interface Conversations extends ConversationFakes, MemoryApp {}

/** A Nest application context with the conversation services over `conversationFakes()`. */
export async function startConversations(): Promise<Conversations> {
	const fakes = conversationFakes();
	return { ...fakes, ...(await startMemoryApp(fakes.database, conversationProviders(fakes))) };
}
