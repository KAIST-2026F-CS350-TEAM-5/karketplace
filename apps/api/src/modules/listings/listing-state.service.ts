/**
 * Every listing status change, each through `LISTING_TRANSITIONS` (`listing.policy.ts`), each a
 * version bump and a `listing.changed` + `listing.statusChanged` event.
 *
 * - The owner's routes: `removeByOwner`, `completeExternally` (through `ListingsService`).
 * - The system: `reserve`, `release`, `complete`, the moves SDD 5.5.1 ties to an exchange. The
 *   caller makes its own checks first and calls them inside its `@Transactional()` method (they
 *   join it). `release` and `complete` on a REMOVED listing change nothing and return it as it is.
 * - An administrator: `removeByAdmin`.
 * No route calls the last four yet. A user who may not see the listing (a REMOVED listing of
 * someone else) gets NOT_FOUND, as from `getListing`. A change that another one got to between
 * reading and writing the listing is CONFLICT `LISTING_MESSAGES.overtaken`.
 */
import { Injectable } from '@nestjs/common';
import type { ListingStatus } from '@karketplace/contracts';
import { AuditLogService, type AuditAction } from '../../common/audit/audit-log.service.js';
import type { Principal } from '../../common/auth/auth.decorators.js';
import { conflict, forbidden, notFound } from '../../common/errors/app-error.js';
import { EventBus } from '../../common/events/event-bus.js';
import { Transactional } from '../../common/persistence/transactional.js';
import { ListingLifecycle } from './listing-lifecycle.hooks.js';
import {
	decide,
	isVisibleTo,
	LISTING_MESSAGES,
	SYSTEM_ACTOR,
	type ListingAction,
	type ListingActor
} from './listing.policy.js';
import {
	ListingRepository,
	type ListingRecord,
	type ListingStateChange
} from './listing.repository.js';

export function actorOf(principal: Principal): ListingActor {
	return { kind: 'user', id: principal.id, isAdmin: principal.isAdmin };
}

/** Columns that go with entering a status. */
function stateChangeFor(to: ListingStatus, now: Date, external = false): ListingStateChange {
	switch (to) {
		case 'COMPLETED':
			return { status: to, completedAt: now, completedExternally: external };
		case 'REMOVED':
			return { status: to, removedAt: now };
		default:
			return { status: to };
	}
}

@Injectable()
export class ListingStateService {
	constructor(
		private readonly listings: ListingRepository,
		private readonly lifecycle: ListingLifecycle,
		private readonly events: EventBus,
		private readonly audit: AuditLogService
	) {}

	/* ---------- the system ---------- */

	/**
	 * AVAILABLE → RESERVED (an exchange proposal accepted). CONFLICT "This listing is no longer
	 * available, so the proposal cannot be accepted." otherwise.
	 */
	@Transactional()
	reserve(listingId: string): Promise<ListingRecord> {
		return this.apply('reserve', listingId, SYSTEM_ACTOR);
	}

	/** RESERVED → AVAILABLE (the exchange canceled); REMOVED stays REMOVED (no write). */
	@Transactional()
	release(listingId: string): Promise<ListingRecord> {
		return this.apply('release', listingId, SYSTEM_ACTOR);
	}

	/**
	 * RESERVED → COMPLETED (both participants confirmed; `completedExternally: false`); REMOVED
	 * stays REMOVED (no write).
	 */
	@Transactional()
	complete(listingId: string): Promise<ListingRecord> {
		return this.apply('complete', listingId, SYSTEM_ACTOR);
	}

	/* ---------- an administrator ---------- */

	/**
	 * Any status but REMOVED → REMOVED by an administrator: tells the lifecycle hooks (cause
	 * `ADMIN`) and audits `listing.removedByAdmin`. Recording why, and telling the owner
	 * (`content.removed`), are the caller's. CONFLICT "This listing is already removed.";
	 * FORBIDDEN for a non-admin.
	 */
	@Transactional()
	async removeByAdmin(listingId: string, admin: Principal): Promise<ListingRecord> {
		return this.remove(listingId, admin, 'removeByAdmin');
	}

	/* ---------- the owner (ListingsService) ---------- */

	/**
	 * `removeListing`. No restriction guard: removing only takes the listing off the market, so an
	 * owner under any restriction may still do it.
	 */
	@Transactional()
	async removeByOwner(listingId: string, me: Principal): Promise<ListingRecord> {
		return this.remove(listingId, me, 'remove');
	}

	/**
	 * `completeListingExternally`: AVAILABLE → COMPLETED with `completedExternally`. No restriction
	 * guard, as for removal: it only takes the listing off the market.
	 */
	@Transactional()
	async completeExternally(listingId: string, me: Principal): Promise<ListingRecord> {
		const hooks = this.lifecycle.hooks;
		const updated = await this.apply(
			'completeExternally',
			listingId,
			actorOf(me),
			async (listing) => {
				if (await hooks.hasAgreedTransaction(listing.id)) {
					throw conflict('This listing is reserved. Complete or cancel the exchange instead.');
				}
			},
			true
		);
		await hooks.onListingCompletedExternally(updated);
		await this.audit.record({
			action: 'listing.completedExternally',
			actorId: me.id,
			targetType: 'Listing',
			targetId: updated.id
		});
		return updated;
	}

	/* ---------- engine ---------- */

	private async remove(
		listingId: string,
		actor: Principal,
		action: Extract<ListingAction, 'remove' | 'removeByAdmin'>
	): Promise<ListingRecord> {
		const updated = await this.apply(action, listingId, actorOf(actor));
		await this.lifecycle.hooks.onListingRemoved(
			updated,
			action === 'removeByAdmin' ? 'ADMIN' : 'OWNER'
		);
		const auditAction: AuditAction =
			action === 'removeByAdmin' ? 'listing.removedByAdmin' : 'listing.removed';
		await this.audit.record({
			action: auditAction,
			actorId: actor.id,
			targetType: 'Listing',
			targetId: updated.id
		});
		return updated;
	}

	/**
	 * Load → policy → optional extra check → conditional write (version + 1) → events. Callers are
	 * `@Transactional()`, so a later throw rolls the write back and drops the events.
	 */
	private async apply(
		action: ListingAction,
		listingId: string,
		actor: ListingActor,
		check?: (listing: ListingRecord) => Promise<void>,
		external = false
	): Promise<ListingRecord> {
		const listing = await this.listings.findById(listingId);
		if (!listing) throw notFound(LISTING_MESSAGES.notFound);
		if (actor.kind === 'user' && !isVisibleTo(listing, actor)) {
			throw notFound(LISTING_MESSAGES.removed);
		}
		const decision = decide(action, listing, actor);
		switch (decision.outcome) {
			case 'forbidden':
				throw forbidden(decision.message);
			case 'conflict':
				throw conflict(decision.message);
			case 'unchanged':
				return listing;
		}
		await check?.(listing);
		const updated = await this.listings.updateIfVersion(
			listing.id,
			listing.version,
			stateChangeFor(decision.to, new Date(), external)
		);
		if (!updated) throw conflict(LISTING_MESSAGES.overtaken);
		await this.events.publish('listing.changed', {
			listingId: updated.id,
			ownerId: updated.ownerId
		});
		await this.events.publish('listing.statusChanged', {
			listingId: updated.id,
			ownerId: updated.ownerId,
			from: decision.from,
			to: decision.to,
			actorId: actor.kind === 'user' ? actor.id : null
		});
		return updated;
	}
}
