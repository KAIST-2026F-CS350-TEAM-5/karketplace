import { Injectable } from '@nestjs/common';
import {
	decodeCursor,
	keysetOrderBy,
	keysetWhere,
	toPage,
	type Page,
	type SortKey
} from '../../common/persistence/pagination.js';
import { PrismaRepository } from '../../common/persistence/prisma-repository.js';
import { Prisma } from '../../generated/prisma/client.js';
import {
	ConversationRepository,
	MessageRepository,
	type ConversationRecord,
	type ConversationSubjectRef,
	type MessageRecord,
	type NewConversation,
	type NewMessage
} from './conversation.repository.js';

/** Last activity first. */
const RECENT: readonly SortKey[] = [
	{ field: 'updatedAt', direction: 'desc', type: 'date' },
	{ field: 'id', direction: 'asc', type: 'uuid' }
];

function subjectWhere(subject: ConversationSubjectRef): Prisma.ConversationWhereInput {
	return 'listingId' in subject
		? { listingId: subject.listingId }
		: { requestId: subject.requestId };
}

@Injectable()
export class PrismaConversationRepository
	extends PrismaRepository
	implements ConversationRepository
{
	findById(id: string): Promise<ConversationRecord | null> {
		return this.db.conversation.findUnique({ where: { id } });
	}

	findBySubjectAndCounterpart(
		subject: ConversationSubjectRef,
		counterpartId: string
	): Promise<ConversationRecord | null> {
		return this.db.conversation.findFirst({ where: { ...subjectWhere(subject), counterpartId } });
	}

	findBySubject(subject: ConversationSubjectRef): Promise<ConversationRecord[]> {
		return this.db.conversation.findMany({
			where: subjectWhere(subject),
			orderBy: [{ createdAt: 'asc' }, { id: 'asc' }]
		});
	}

	async pageForUser(
		userId: string,
		limit: number,
		cursor: string | undefined
	): Promise<Page<ConversationRecord>> {
		const after = decodeCursor(cursor, RECENT);
		const rows = await this.db.conversation.findMany({
			where: {
				AND: [
					{ OR: [{ ownerId: userId }, { counterpartId: userId }] },
					keysetWhere(RECENT, after) as Prisma.ConversationWhereInput
				]
			},
			orderBy: keysetOrderBy(RECENT) as Prisma.ConversationOrderByWithRelationInput[],
			take: limit + 1
		});
		return toPage(rows, limit, RECENT);
	}

	async lockOpening(subject: ConversationSubjectRef, counterpartId: string): Promise<void> {
		const key =
			'listingId' in subject
				? `conversation:listing:${subject.listingId}:${counterpartId}`
				: `conversation:request:${subject.requestId}:${counterpartId}`;
		await this.db.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${key}, 0))`;
	}

	create(input: NewConversation): Promise<ConversationRecord> {
		const { subject, ownerId, counterpartId, openedBy, now } = input;
		return this.db.conversation.create({
			data: {
				...('listingId' in subject
					? { listingId: subject.listingId }
					: { requestId: subject.requestId }),
				ownerId,
				counterpartId,
				createdAt: now,
				updatedAt: now,
				participants: {
					create: [ownerId, counterpartId].map((userId) => ({
						userId,
						lastReadSeq: 0,
						lastReadAt: userId === openedBy ? now : null
					}))
				}
			}
		});
	}

	async lockById(id: string): Promise<void> {
		await this.db.$queryRaw`SELECT id FROM "Conversation" WHERE id = ${id}::uuid FOR UPDATE`;
	}

	async allocateSeq(conversationId: string, now: Date): Promise<number> {
		const updated = await this.db.conversation.update({
			where: { id: conversationId },
			data: { lastSeq: { increment: 1 }, lastMessageAt: now, updatedAt: now },
			select: { lastSeq: true }
		});
		return updated.lastSeq;
	}

	async advanceRead(conversationId: string, userId: string, seq: number, now: Date): Promise<void> {
		await this.db.conversationParticipant.updateMany({
			where: { conversationId, userId, lastReadSeq: { lt: seq } },
			data: { lastReadSeq: seq, lastReadAt: now }
		});
	}

	async markRead(conversationId: string, userId: string, now: Date): Promise<boolean> {
		const moved = await this.db.$executeRaw`
			UPDATE "ConversationParticipant" AS p
			SET "lastReadSeq" = c."lastSeq", "lastReadAt" = ${now}
			FROM "Conversation" AS c
			WHERE c.id = p."conversationId"
				AND p."conversationId" = ${conversationId}::uuid
				AND p."userId" = ${userId}::uuid
				AND p."lastReadSeq" < c."lastSeq"`;
		return moved > 0;
	}

	async unreadCounts(
		userId: string,
		conversationIds: readonly string[]
	): Promise<Map<string, number>> {
		if (conversationIds.length === 0) return new Map();
		const rows = await this.db.$queryRaw<{ conversationId: string; unread: number }[]>`
			SELECT p."conversationId", count(m.id)::int AS unread
			FROM "ConversationParticipant" AS p
			JOIN "Message" AS m
				ON m."conversationId" = p."conversationId"
				AND m.seq > p."lastReadSeq"
				AND m."senderId" IS DISTINCT FROM p."userId"
			WHERE p."userId" = ${userId}::uuid
				AND p."conversationId" IN (${Prisma.join(conversationIds.map((id) => Prisma.sql`${id}::uuid`))})
			GROUP BY p."conversationId"`;
		return new Map(rows.map((r) => [r.conversationId, r.unread]));
	}

	async unreadTotal(userId: string): Promise<number> {
		const [row] = await this.db.$queryRaw<{ unread: number }[]>`
			SELECT count(m.id)::int AS unread
			FROM "ConversationParticipant" AS p
			JOIN "Message" AS m
				ON m."conversationId" = p."conversationId"
				AND m.seq > p."lastReadSeq"
				AND m."senderId" IS DISTINCT FROM p."userId"
			WHERE p."userId" = ${userId}::uuid`;
		return row?.unread ?? 0;
	}
}

@Injectable()
export class PrismaMessageRepository extends PrismaRepository implements MessageRepository {
	create(input: NewMessage): Promise<MessageRecord> {
		return this.db.message.create({ data: input });
	}

	findByClientMessageId(
		conversationId: string,
		clientMessageId: string
	): Promise<MessageRecord | null> {
		return this.db.message.findUnique({
			where: { conversationId_clientMessageId: { conversationId, clientMessageId } }
		});
	}

	findByConversation(conversationId: string): Promise<MessageRecord[]> {
		return this.db.message.findMany({ where: { conversationId }, orderBy: { seq: 'asc' } });
	}

	async lastOf(
		conversations: readonly Pick<ConversationRecord, 'id' | 'lastSeq'>[]
	): Promise<Map<string, MessageRecord>> {
		const keys = conversations
			.filter((c) => c.lastSeq > 0)
			.map((c) => ({ conversationId: c.id, seq: c.lastSeq }));
		if (keys.length === 0) return new Map();
		const rows = await this.db.message.findMany({ where: { OR: keys } });
		return new Map(rows.map((m) => [m.conversationId, m]));
	}
}
