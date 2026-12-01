/**
 * The conversations module's read face, exported for other modules (exchange, notifications,
 * realtime) and used by its own controller. Reads join the caller's transaction when there is one.
 *
 *   const c = await this.conversationQuery.assertParticipant(id, me.id); // NOT_FOUND otherwise
 *   const lock = await this.conversationQuery.lockFor(c, me.id);         // null | ConversationLock
 *   const total = await this.conversationQuery.unreadTotalFor(userId);   // /me/unread-counts
 *
 * Locks are computed on every read from the subject's current status, the exchange view and the
 * restriction policy (`conversation.policy.ts`); nothing rewrites conversation rows when a listing
 * or request changes.
 */
import { Injectable } from '@nestjs/common';
import type {
	ConversationDetail,
	ConversationLock,
	ConversationSummary,
	UserSummary
} from '@karketplace/contracts';
import { notFound } from '../../common/errors/app-error.js';
import type { Page } from '../../common/persistence/pagination.js';
import { ListingsService } from '../listings/listings.service.js';
import { RequestsService } from '../requests/requests.service.js';
import { RestrictionPolicy } from '../users/restriction-policy.service.js';
import { UsersService } from '../users/users.service.js';
import { ConversationExchange } from './conversation-exchange.port.js';
import {
	canStartExchange,
	conversationLock,
	CONVERSATION_MESSAGES,
	holdsReservation,
	isParticipant,
	otherParticipant,
	type LockFacts
} from './conversation.policy.js';
import {
	ConversationRepository,
	MessageRepository,
	type ConversationRecord
} from './conversation.repository.js';
import {
	subjectFacts,
	toMessageView,
	toSubjectView,
	type SubjectSnippets
} from './conversations.views.js';

export interface ConversationParticipants {
	/** Owner of the listing or request. */
	ownerId: string;
	/** The student who opened the conversation (responder or interested student). */
	counterpartId: string;
}

export type ConversationSubjectOf =
	| { kind: 'LISTING'; listingId: string }
	| { kind: 'REQUEST'; requestId: string };

@Injectable()
export class ConversationQueryService {
	constructor(
		private readonly conversations: ConversationRepository,
		private readonly messages: MessageRepository,
		private readonly listingQuery: ListingsService,
		private readonly requestQuery: RequestsService,
		private readonly users: UsersService,
		private readonly restrictions: RestrictionPolicy,
		private readonly exchange: ConversationExchange
	) {}

	/* ---------- lookups for other modules ---------- */

	findById(id: string): Promise<ConversationRecord | null> {
		return this.conversations.findById(id);
	}

	/** The conversation, or NOT_FOUND (participant message) when it does not exist. */
	async getOrFail(id: string): Promise<ConversationRecord> {
		const conversation = await this.conversations.findById(id);
		if (!conversation) throw notFound(CONVERSATION_MESSAGES.notFound);
		return conversation;
	}

	/**
	 * The conversation if `userId` is one of its two participants, else NOT_FOUND "This
	 * conversation does not exist or you are not a participant." (same answer as missing).
	 */
	async assertParticipant(conversationId: string, userId: string): Promise<ConversationRecord> {
		const conversation = await this.conversations.findById(conversationId);
		if (!conversation || !isParticipant(conversation, userId)) {
			throw notFound(CONVERSATION_MESSAGES.notFound);
		}
		return conversation;
	}

	async participantsOf(conversationId: string): Promise<ConversationParticipants> {
		const c = await this.getOrFail(conversationId);
		return { ownerId: c.ownerId, counterpartId: c.counterpartId };
	}

	async subjectOf(conversationId: string): Promise<ConversationSubjectOf> {
		return subjectRefOf(await this.getOrFail(conversationId));
	}

	/** Every conversation on the listing, `createdAt` asc (exchange: system messages, lookups). */
	conversationsOfListing(listingId: string): Promise<ConversationRecord[]> {
		return this.conversations.findBySubject({ listingId });
	}

	conversationsOfRequest(requestId: string): Promise<ConversationRecord[]> {
		return this.conversations.findBySubject({ requestId });
	}

	/** Distinct participant ids of the listing's conversations (socket audiences). */
	async participantIdsOfListing(listingId: string): Promise<string[]> {
		return participantIds(await this.conversationsOfListing(listingId));
	}

	async participantIdsOfRequest(requestId: string): Promise<string[]> {
		return participantIds(await this.conversationsOfRequest(requestId));
	}

	/** `UnreadCounts.messages`: unread messages (system messages included) over all conversations. */
	unreadTotalFor(userId: string): Promise<number> {
		return this.conversations.unreadTotal(userId);
	}

	/** The lock for `viewerId` (a participant) right now. Same rules as reading and sending. */
	async lockFor(
		conversation: ConversationRecord,
		viewerId: string
	): Promise<ConversationLock | null> {
		const snippets = await this.snippetsFor([conversation]);
		const [facts] = await this.lockFacts([conversation], viewerId, snippets);
		return conversationLock(facts!);
	}

	/* ---------- views for the controller ---------- */

	/**
	 * `listConversations`: one keyset query for the page, then one batch each for last messages,
	 * unread counts, counterpart summaries, listing snippets (+ images), request snippets and
	 * reservation holders; restriction checks go through the cached `RestrictionPolicy`, once per
	 * distinct user.
	 */
	async page(
		viewerId: string,
		limit: number,
		cursor: string | undefined
	): Promise<Page<ConversationSummary>> {
		const page = await this.conversations.pageForUser(viewerId, limit, cursor);
		const rows = page.items;
		if (rows.length === 0) return { items: [], nextCursor: page.nextCursor };
		const ids = rows.map((c) => c.id);
		const [snippets, last, unread, people] = await Promise.all([
			this.snippetsFor(rows),
			this.messages.lastOf(rows),
			this.conversations.unreadCounts(viewerId, ids),
			this.users.summaries(rows.map((c) => otherParticipant(c, viewerId)))
		]);
		const facts = await this.lockFacts(rows, viewerId, snippets);
		const items = rows.map((c, i): ConversationSummary => {
			const lastMessage = last.get(c.id);
			const counterpartId = otherParticipant(c, viewerId);
			return {
				id: c.id,
				subject: toSubjectView(c, snippets, viewerId),
				counterpart: people.get(counterpartId) ?? formerStudent(counterpartId),
				lastMessage: lastMessage ? toMessageView(lastMessage) : null,
				unreadCount: unread.get(c.id) ?? 0,
				updatedAt: c.updatedAt.toISOString(),
				readOnly: conversationLock(facts[i]!) !== null
			};
		});
		return { items, nextCursor: page.nextCursor };
	}

	/** `getConversation`: participant only; every message oldest first; no side effects. */
	async detail(conversationId: string, viewerId: string): Promise<ConversationDetail> {
		const c = await this.assertParticipant(conversationId, viewerId);
		const [snippets, messages, people, transaction, transactBlocked] = await Promise.all([
			this.snippetsFor([c]),
			this.messages.findByConversation(c.id),
			this.users.summaries([c.ownerId, c.counterpartId]),
			c.listingId
				? this.exchange.view.latestTransactionDetail(c.id, viewerId)
				: Promise.resolve(null),
			this.restrictions.isBlocked(viewerId, 'TRANSACT')
		]);
		const [facts] = await this.lockFacts([c], viewerId, snippets);
		const lock = conversationLock(facts!);
		return {
			id: c.id,
			subject: toSubjectView(c, snippets, viewerId),
			owner: people.get(c.ownerId) ?? formerStudent(c.ownerId),
			counterpart: people.get(c.counterpartId) ?? formerStudent(c.counterpartId),
			messages: messages.map(toMessageView),
			lock,
			transaction,
			canStartExchange:
				this.exchange.isBound &&
				canStartExchange({
					subject: facts!.subject,
					transactionStatus: transaction?.status ?? null,
					lock,
					viewerTransactBlocked: transactBlocked
				})
		};
	}

	/* ---------- internals ---------- */

	private async snippetsFor(rows: readonly ConversationRecord[]): Promise<SubjectSnippets> {
		const listingIds = rows.flatMap((c) => (c.listingId ? [c.listingId] : []));
		const requestIds = rows.flatMap((c) => (c.requestId ? [c.requestId] : []));
		const [listings, requests] = await Promise.all([
			listingIds.length ? this.listingQuery.snippets(listingIds) : Promise.resolve(new Map()),
			requestIds.length ? this.requestQuery.snippets(requestIds) : Promise.resolve(new Map())
		]);
		return { listings, requests };
	}

	/** Lock facts per row (same order), batched: one holder lookup, one restriction read per user. */
	private async lockFacts(
		rows: readonly ConversationRecord[],
		viewerId: string,
		snippets: SubjectSnippets
	): Promise<LockFacts[]> {
		const reserved = [
			...new Set(
				rows.flatMap((c) =>
					c.listingId && snippets.listings.get(c.listingId)?.status === 'RESERVED'
						? [c.listingId]
						: []
				)
			)
		];
		const others = [...new Set(rows.map((c) => otherParticipant(c, viewerId)))];
		const [holders, viewerBlocked, othersBlocked] = await Promise.all([
			reserved.length
				? this.exchange.view.reservationHolders(reserved)
				: Promise.resolve(new Map()),
			this.restrictions.isBlocked(viewerId, 'COMMUNICATE'),
			Promise.all(others.map((id) => this.restrictions.isBlocked(id, 'COMMUNICATE')))
		]);
		const blocked = new Map(others.map((id, i) => [id, othersBlocked[i]!]));
		return rows.map((c) => ({
			subject: subjectFacts(
				c,
				snippets,
				c.listingId ? holdsReservation(holders.get(c.listingId), c) : false
			),
			viewerBlocked,
			counterpartBlocked: blocked.get(otherParticipant(c, viewerId)) ?? false
		}));
	}
}

export function subjectRefOf(c: ConversationRecord): ConversationSubjectOf {
	return c.listingId
		? { kind: 'LISTING', listingId: c.listingId }
		: { kind: 'REQUEST', requestId: c.requestId! };
}

function participantIds(rows: readonly ConversationRecord[]): string[] {
	return [...new Set(rows.flatMap((c) => [c.ownerId, c.counterpartId]))];
}

function formerStudent(id: string): UserSummary {
	return { id, displayName: 'Former student' };
}
