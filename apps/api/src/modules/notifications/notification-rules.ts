/**
 * The one table from domain events to inbox rows: for each notifying event, who gets a row and
 * what it says. Each rule only reads (through `NotificationFacts`) and returns drafts; the
 * subscriber writes them in one transaction and announces `notification.created` per row. Events
 * absent from this table write no row (their socket events come from the realtime module).
 */
import { Injectable } from '@nestjs/common';
import type { DomainEventMap, DomainEventName } from '../../common/events/domain-events.js';
import { ExchangeQueryService } from '../exchange/exchange-query.service.js';
import { ListingsService } from '../listings/listings.service.js';
import { RequestsService } from '../requests/requests.service.js';
import { UsersService } from '../users/users.service.js';
import { NotificationSources } from './notification-sources.js';
import type { NotificationDraft } from './notification.repository.js';
import { NOTIFICATION_TEXT as T, type NotificationContent } from './notification.policy.js';

/** Read helpers the rules share; all go through exported services or `NotificationSources`. */
@Injectable()
export class NotificationFacts {
	constructor(
		private readonly users: UsersService,
		private readonly listings: ListingsService,
		private readonly requests: RequestsService,
		private readonly exchange: ExchangeQueryService,
		readonly sources: NotificationSources
	) {}

	async name(userId: string): Promise<string> {
		return (await this.users.findById(userId))?.displayName ?? 'Someone';
	}

	async listingTitle(listingId: string): Promise<string> {
		return (await this.listings.findById(listingId))?.title ?? 'your listing';
	}

	async requestTitle(requestId: string): Promise<string | null> {
		return (await this.requests.findById(requestId))?.title ?? null;
	}

	/** The transaction with its listing title, or `null` when it no longer exists. */
	async transaction(transactionId: string) {
		const tx = await this.exchange.findById(transactionId);
		return tx ? { ...tx, listingTitle: await this.listingTitle(tx.listingId) } : null;
	}
}

type Rule<N extends DomainEventName> = (
	payload: DomainEventMap[N],
	facts: NotificationFacts
) => Promise<NotificationDraft[]>;

const row = (
	recipientId: string,
	content: NotificationContent,
	resourceId: string | null
): NotificationDraft => ({ recipientId, resourceId, ...content });

export const NOTIFICATION_RULES: { [N in DomainEventName]?: Rule<N> } = {
	/** MESSAGE to the other participant, one row per message. */
	'message.sent': async (e, f) => {
		const message = await f.sources.message(e.messageId);
		if (!message) return [];
		const content = T.message(e.conversationId, await f.name(e.senderId), message.body);
		return [row(e.recipientId, content, e.conversationId)];
	},

	'request.responded': async (e, f) => [
		row(
			e.requesterId,
			T.requestResponse(
				e.conversationId,
				await f.name(e.responderId),
				await f.requestTitle(e.requestId)
			),
			e.conversationId
		)
	],

	'request.expired': async (e, f) => [
		row(
			e.requesterId,
			T.requestExpired(e.requestId, await f.requestTitle(e.requestId)),
			e.requestId
		)
	],

	'exchange.proposed': async (e, f) => {
		const tx = await f.transaction(e.transactionId);
		if (!tx) return [];
		const content = T.proposal(
			e.conversationId,
			await f.name(e.proposerId),
			tx.listingTitle,
			e.isChange
		);
		return [row(e.recipientId, content, e.transactionId)];
	},

	/** Both participants, the accepter included. */
	'exchange.accepted': async (e, f) => {
		const [title, at] = [
			await f.listingTitle(e.listingId),
			await f.sources.arrangementTime(e.arrangementId)
		];
		if (!at) return [];
		const content = T.accepted(e.transactionId, title, at, e.isChange);
		return e.participantIds.map((id) => row(id, content, e.transactionId));
	},

	'exchange.rejected': async (e, f) => [
		row(e.proposerId, T.declined(e.conversationId, await f.name(e.rejectedById)), e.transactionId)
	],

	/** A participant's cancel tells the other; a system cancel tells both, with the stored reason. */
	'transaction.canceled': async (e, f) => {
		const tx = await f.transaction(e.transactionId);
		if (!tx) return [];
		const content = e.canceledById
			? T.canceledByParticipant(e.transactionId, await f.name(e.canceledById), tx.listingTitle)
			: T.canceledBySystem(
					e.conversationId,
					tx.cancelReason ?? 'The exchange was canceled.',
					tx.listingTitle
				);
		return e.notifyUserIds.map((id) => row(id, content, e.transactionId));
	},

	'transaction.completionConfirmed': async (e, f) => {
		const tx = await f.transaction(e.transactionId);
		if (!tx) return [];
		const content = T.completionRequested(
			e.transactionId,
			await f.name(e.confirmerId),
			tx.listingTitle
		);
		return [row(e.otherId, content, e.transactionId)];
	},

	'transaction.completed': async (e, f) => {
		const content = T.completed(e.transactionId, await f.listingTitle(e.listingId));
		return e.participantIds.map((id) => row(id, content, e.transactionId));
	},

	'review.created': async (e, f) => {
		const rating = await f.sources.reviewRating(e.reviewId);
		if (rating === null) return [];
		const content = T.review(e.revieweeId, await f.name(e.reviewerId), rating);
		return [row(e.revieweeId, content, e.reviewId)];
	},

	'content.removed': async (e, f) => [
		row(
			e.ownerId,
			e.targetType === 'LISTING'
				? T.listingRemoved(e.targetId, await f.listingTitle(e.targetId))
				: T.requestRemoved(e.targetId, await f.requestTitle(e.targetId)),
			e.targetId
		)
	],

	'user.restricted': async (e, f) => {
		const r = await f.sources.restriction(e.restrictionId);
		if (!r) return [];
		return [row(e.userId, T.restricted(r.scope, r.startsAt, r.endsAt, r.reason), e.restrictionId)];
	},

	'user.restrictionLifted': async (e, f) => {
		const r = await f.sources.restriction(e.restrictionId);
		if (!r) return [];
		return [row(e.userId, T.restrictionLifted(r.scope), e.restrictionId)];
	},

	'report.resolved': async (e) => [row(e.reporterId, T.reportResolved(), e.reportId)]
};
