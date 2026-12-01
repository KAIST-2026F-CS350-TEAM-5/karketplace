/**
 * Every change to an existing item request, each decided by `decide` (`request.policy.ts`), each
 * publishing `request.changed`, and `request.statusChanged` when the status moves. A change by a
 * user locks the request's row (`FOR UPDATE`) first and decides on what it finds there. The
 * requester's own changes (`edit`, `fulfill`, `cancel`, `removeByOwner`) serve the request routes
 * through `RequestsService`. Exported, with no route of their own:
 *
 * - `removeByAdmin(requestId, admin)`: an administrator takes a request down (audited as
 *   `request.removedByAdmin`). Joins the caller's transaction.
 * - `expireOverdue(now)`: closes every request stored ACTIVE whose deadline day has ended
 *   (CANCELED / EXPIRED) in one conditional update, as the system actor, and publishes
 *   `request.expired` for each. Reads already show such a request as expired; this writes it down.
 *
 * A user who may not see the request (a REMOVED request, unless they are its requester or an
 * administrator) gets NOT_FOUND, as from `getRequest`.
 */
import { Injectable, Logger } from '@nestjs/common';
import { serviceToday } from '@karketplace/contracts';
import { AuditLogService } from '../../common/audit/audit-log.service.js';
import type { Principal } from '../../common/auth/auth.decorators.js';
import { AppError, conflict, forbidden, notFound } from '../../common/errors/app-error.js';
import { EventBus } from '../../common/events/event-bus.js';
import { Transactional } from '../../common/persistence/transactional.js';
import { RestrictionPolicy } from '../users/restriction-policy.service.js';
import {
	ItemRequestRepository,
	type ItemRequestContent,
	type ItemRequestRecord,
	type ItemRequestStateChange
} from './item-request.repository.js';
import {
	decide,
	effectiveState,
	isVisibleTo,
	REQUEST_MESSAGES,
	responseDecision,
	SYSTEM_REQUEST_ACTOR,
	type RequestAction,
	type RequestActor,
	type RequestDecision
} from './request.policy.js';

type RequestMove = Extract<RequestDecision, { outcome: 'move' }>;

function actorOf(principal: Principal): RequestActor {
	return { kind: 'user', id: principal.id, isAdmin: principal.isAdmin };
}

function failUnlessMove(decision: RequestDecision): RequestMove {
	switch (decision.outcome) {
		case 'forbidden':
			throw forbidden(decision.message);
		case 'conflict':
			throw conflict(decision.message);
		default:
			return decision;
	}
}

/** The columns a move that closes or removes a request writes, closed at `now`. */
function closing(move: RequestMove, now: Date): ItemRequestStateChange {
	return { status: move.to, closeReason: move.closeReason, closedAt: now };
}

const idsOf = (request: ItemRequestRecord) => ({
	requestId: request.id,
	requesterId: request.requesterId
});

@Injectable()
export class RequestStateService {
	private readonly logger = new Logger('RequestStateService');

	constructor(
		private readonly requests: ItemRequestRepository,
		private readonly restrictions: RestrictionPolicy,
		private readonly events: EventBus,
		private readonly audit: AuditLogService
	) {}

	/* ---------- for the requester ---------- */

	/**
	 * `updateRequest`, in the route comment's order: NOT_FOUND, FORBIDDEN, CONFLICT (not ACTIVE),
	 * RESTRICTED (POST_CONTENT). The status stays ACTIVE.
	 */
	@Transactional()
	async edit(
		requestId: string,
		me: Principal,
		content: ItemRequestContent
	): Promise<ItemRequestRecord> {
		const { request } = await this.lockAndDecide('edit', requestId, me, new Date());
		await this.restrictions.assertAllowed(me.id, 'POST_CONTENT');
		const updated = await this.requests.update(request.id, content);
		await this.events.publish('request.changed', idsOf(updated));
		return updated;
	}

	/** `fulfillRequest`: ACTIVE → FULFILLED / FULFILLED_BY_OWNER. No restriction guard. */
	@Transactional()
	fulfill(requestId: string, me: Principal): Promise<ItemRequestRecord> {
		return this.close('fulfill', requestId, me);
	}

	/** `cancelRequest`: ACTIVE → CANCELED / CANCELED_BY_OWNER. No restriction guard. */
	@Transactional()
	cancel(requestId: string, me: Principal): Promise<ItemRequestRecord> {
		return this.close('cancel', requestId, me);
	}

	/** `removeRequest`: any status but REMOVED → REMOVED; audited. No restriction guard. */
	@Transactional()
	async removeByOwner(requestId: string, me: Principal): Promise<ItemRequestRecord> {
		const updated = await this.close('remove', requestId, me);
		await this.audit.record({
			action: 'request.removed',
			actorId: me.id,
			targetType: 'ItemRequest',
			targetId: updated.id
		});
		return updated;
	}

	/* ---------- without a requester route ---------- */

	/**
	 * Any status but REMOVED → REMOVED / REMOVED by an administrator; audited. FORBIDDEN "Only
	 * administrators can use moderation tools." for anyone else, CONFLICT "This request is already
	 * removed.".
	 */
	@Transactional()
	async removeByAdmin(requestId: string, admin: Principal): Promise<ItemRequestRecord> {
		const updated = await this.close('removeByAdmin', requestId, admin);
		await this.audit.record({
			action: 'request.removedByAdmin',
			actorId: admin.id,
			targetType: 'ItemRequest',
			targetId: updated.id
		});
		return updated;
	}

	/**
	 * Expire every request stored ACTIVE whose deadline day (Korea time) ended before `now`, in one
	 * conditional update, so running it twice, or from two instances at once, closes each request
	 * once and never one a user changed meanwhile. Publishes `request.expired`, `request.changed`
	 * and `request.statusChanged` (actor `null`) per request. Returns how many it closed.
	 */
	@Transactional()
	async expireOverdue(now: Date = new Date()): Promise<number> {
		// The same decision for every request the update closes: stored ACTIVE, whoever asked.
		const move = failUnlessMove(
			decide(
				'expire',
				{ requesterId: null, status: 'ACTIVE', closeReason: null },
				SYSTEM_REQUEST_ACTOR
			)
		);
		const expired = await this.requests.closeOverdue(serviceToday(now), closing(move, now));
		for (const request of expired) {
			await this.events.publish('request.expired', idsOf(request));
			await this.events.publish('request.changed', idsOf(request));
			await this.events.publish('request.statusChanged', {
				...idsOf(request),
				from: move.from,
				to: move.to,
				actorId: null
			});
		}
		if (expired.length > 0) this.logger.log(`Expired ${expired.length} item request(s)`);
		return expired.length;
	}

	/** Holds the request row lock through the caller's transaction and its response message write. */
	async lockForResponse(requestId: string, responder: Principal): Promise<ItemRequestRecord> {
		const request = await this.lockVisible(requestId, responder);
		const decision = responseDecision(
			{ requesterId: request.requesterId, status: effectiveState(request, new Date()).status },
			responder.id
		);
		if (!decision.ok) throw new AppError(decision.code, decision.message);
		await this.restrictions.assertAllowed(responder.id, 'COMMUNICATE');
		if (await this.restrictions.isBlocked(request.requesterId, 'COMMUNICATE')) {
			throw forbidden(REQUEST_MESSAGES.requesterBlocked);
		}
		return request;
	}

	/* ---------- engine ---------- */

	private async lockVisible(requestId: string, viewer: Principal): Promise<ItemRequestRecord> {
		const request = await this.requests.lockById(requestId);
		if (!request) throw notFound(REQUEST_MESSAGES.notFound);
		if (!isVisibleTo(request, viewer)) throw notFound(REQUEST_MESSAGES.removed);
		return request;
	}

	/**
	 * Lock the row, then decide `action` for `me` on the request's effective state at `now`:
	 * NOT_FOUND (missing, or hidden from `me`), FORBIDDEN, CONFLICT. Callers are
	 * `@Transactional()`.
	 */
	private async lockAndDecide(
		action: RequestAction,
		requestId: string,
		me: Principal,
		now: Date
	): Promise<{ request: ItemRequestRecord; move: RequestMove }> {
		const request = await this.lockVisible(requestId, me);
		const facts = { requesterId: request.requesterId, ...effectiveState(request, now) };
		return { request, move: failUnlessMove(decide(action, facts, actorOf(me))) };
	}

	/** Lock → decide → write the closing move → events. Every such action moves the status. */
	private async close(
		action: Exclude<RequestAction, 'edit' | 'expire'>,
		requestId: string,
		me: Principal
	): Promise<ItemRequestRecord> {
		const now = new Date();
		const { request, move } = await this.lockAndDecide(action, requestId, me, now);
		const updated = await this.requests.update(request.id, closing(move, now));
		await this.events.publish('request.changed', idsOf(updated));
		await this.events.publish('request.statusChanged', {
			...idsOf(updated),
			from: move.from,
			to: move.to,
			actorId: me.id
		});
		return updated;
	}
}
