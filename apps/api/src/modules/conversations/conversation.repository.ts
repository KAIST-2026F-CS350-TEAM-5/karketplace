/**
 * Repository ports for conversations (with their two participant rows, which hold the read
 * positions) and messages. Records are the generated Prisma rows.
 */
import type { Page } from '../../common/persistence/pagination.js';
import type { Conversation, Message } from '../../generated/prisma/client.js';

export type ConversationRecord = Conversation;
export type MessageRecord = Message;

export type ConversationSubjectRef = { listingId: string } | { requestId: string };

export interface NewConversation {
	subject: ConversationSubjectRef;
	ownerId: string;
	counterpartId: string;
	/** The participant whose read marker starts at "now" (the opener). */
	openedBy: string;
	now: Date;
}

export abstract class ConversationRepository {
	abstract findById(id: string): Promise<ConversationRecord | null>;
	/** The counterpart's conversation on a listing or request, if any. */
	abstract findBySubjectAndCounterpart(
		subject: ConversationSubjectRef,
		counterpartId: string
	): Promise<ConversationRecord | null>;
	/** Every conversation on a listing or request, `createdAt` asc. */
	abstract findBySubject(subject: ConversationSubjectRef): Promise<ConversationRecord[]>;
	/** Conversations where the user is owner or counterpart: `updatedAt` desc, `id` keyset page. */
	abstract pageForUser(
		userId: string,
		limit: number,
		cursor: string | undefined
	): Promise<Page<ConversationRecord>>;
	/**
	 * Serialize openers of the same (subject, counterpart) for the rest of the transaction
	 * (advisory transaction lock), so two concurrent opens create one conversation.
	 */
	abstract lockOpening(subject: ConversationSubjectRef, counterpartId: string): Promise<void>;
	/** The conversation and both participant rows. */
	abstract create(input: NewConversation): Promise<ConversationRecord>;
	/** Serialize retry detection and the subsequent append with other message writes. */
	abstract lockById(id: string): Promise<void>;
	/**
	 * Allocate the next `seq`: `lastSeq + 1` under the conversation row lock (held until the
	 * transaction ends, so appends are totally ordered), bumping `lastMessageAt` and `updatedAt`.
	 */
	abstract allocateSeq(conversationId: string, now: Date): Promise<number>;
	/** Move the user's read position up to `seq` (never down). */
	abstract advanceRead(
		conversationId: string,
		userId: string,
		seq: number,
		now: Date
	): Promise<void>;
	/** Move the user's read position to the conversation's `lastSeq`; `true` if it moved. */
	abstract markRead(conversationId: string, userId: string, now: Date): Promise<boolean>;
	/** Unread per conversation for the user: `seq` above the read position, not sent by the user. */
	abstract unreadCounts(
		userId: string,
		conversationIds: readonly string[]
	): Promise<Map<string, number>>;
	/** The same, summed over all of the user's conversations. */
	abstract unreadTotal(userId: string): Promise<number>;
}

export interface NewMessage {
	actorId?: string | null;
	conversationId: string;
	seq: number;
	senderId: string | null;
	clientMessageId?: string | null;
	body: string;
	createdAt: Date;
}

export abstract class MessageRepository {
	abstract create(input: NewMessage): Promise<MessageRecord>;
	abstract findByClientMessageId(
		conversationId: string,
		clientMessageId: string
	): Promise<MessageRecord | null>;
	/** Every message of the conversation, `seq` asc. */
	abstract findByConversation(conversationId: string): Promise<MessageRecord[]>;
	/** The message with `seq = lastSeq` of each conversation (those with `lastSeq > 0`). One query. */
	abstract lastOf(
		conversations: readonly Pick<ConversationRecord, 'id' | 'lastSeq'>[]
	): Promise<Map<string, MessageRecord>>;
}
