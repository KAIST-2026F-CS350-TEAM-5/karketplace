/**
 * The one place other modules ask "may this user do X?". Inject it (import `UsersModule`):
 *
 *   await this.restrictions.assertAllowed(me.id, 'POST_CONTENT');   // throws RESTRICTED
 *   if (await this.restrictions.isBlocked(otherId, 'COMMUNICATE')) lock = 'COUNTERPART_SUSPENDED';
 *
 * Reads go through the Valkey `RestrictionCache` and fall back to Postgres on a miss or a Valkey
 * failure (Postgres is the source of truth). Code that creates, lifts or expires a restriction
 * calls `restrictionsChanged(userId)` inside its transaction: the cache entry is dropped now and
 * again after commit, and `account.changed` is published.
 */
import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import type { UserRestriction } from '@karketplace/contracts';
import { restricted } from '../../common/errors/app-error.js';
import { EventBus } from '../../common/events/event-bus.js';
import {
	RestrictionCache,
	type CachedRestriction
} from '../../infrastructure/valkey/valkey-stores.js';
import {
	blockingRestriction,
	isSuspended,
	restrictedMessage,
	restrictionsInForce,
	type GuardedAction
} from './restriction.policy.js';
import { RestrictionRepository } from './restriction.repository.js';
import { restrictionView } from './users.views.js';

export type { GuardedAction } from './restriction.policy.js';

/** Cache lifetime; entries are also checked against the clock on every read. */
const CACHE_TTL_SECONDS = 300;

/** A restriction as loaded from the database or the cache. */
export interface LoadedRestriction {
	id: string;
	userId: string;
	scope: CachedRestriction['scope'];
	reason: string;
	startsAt: Date;
	endsAt: Date | null;
	createdBy: string;
	reportId: string | null;
}

@Injectable()
export class RestrictionPolicy implements OnModuleInit {
	private readonly logger = new Logger('RestrictionPolicy');

	constructor(
		private readonly repository: RestrictionRepository,
		private readonly cache: RestrictionCache,
		private readonly events: EventBus
	) {}

	onModuleInit(): void {
		// Belt and braces: any restriction event drops the cache entry after its commit, even if
		// the publisher forgot `restrictionsChanged`.
		const drop = ({ payload }: { payload: { userId: string } }) => this.invalidate(payload.userId);
		this.events.subscribe('user.restricted', drop);
		this.events.subscribe('user.restrictionLifted', drop);
		this.events.subscribe('user.restrictionExpired', drop);
		this.events.subscribe('account.changed', drop);
	}

	/** Throws RESTRICTED (with the contract wording) when an active restriction blocks `action`. */
	async assertAllowed(userId: string, action: GuardedAction): Promise<void> {
		const blocking = blockingRestriction(await this.load(userId), action, new Date());
		if (blocking) throw restricted(restrictedMessage(blocking));
	}

	/** Whether `action` is blocked for `userId` (for checks about another user, e.g. a lock). */
	async isBlocked(userId: string, action: GuardedAction): Promise<boolean> {
		return blockingRestriction(await this.load(userId), action, new Date()) !== null;
	}

	/** True when an ALL restriction is in force (public profile `suspended`). */
	async isSuspended(userId: string): Promise<boolean> {
		return isSuspended(await this.load(userId), new Date());
	}

	/** Restrictions in force now, as the contract shows them (`CurrentUser.restrictions`). */
	async activeRestrictions(userId: string): Promise<UserRestriction[]> {
		return restrictionsInForce(await this.load(userId), new Date()).map(restrictionView);
	}

	/**
	 * Call after creating, lifting or expiring a restriction of `userId`, inside the same
	 * `@Transactional()` method. Drops the cache and publishes `account.changed`.
	 */
	async restrictionsChanged(userId: string): Promise<void> {
		await this.invalidate(userId);
		await this.events.publish('account.changed', { userId });
	}

	private async invalidate(userId: string): Promise<void> {
		try {
			await this.cache.invalidate(userId);
		} catch (error) {
			this.logger.warn(`Restriction cache invalidation failed: ${(error as Error).message}`);
		}
	}

	private async load(userId: string): Promise<LoadedRestriction[]> {
		try {
			const cached = await this.cache.get(userId);
			if (cached) return cached.map((r) => fromCache(userId, r));
		} catch (error) {
			this.logger.warn(
				`Restriction cache read failed, using the database: ${(error as Error).message}`
			);
		}
		const rows = await this.repository.findUnexpired(userId, new Date());
		const loaded: LoadedRestriction[] = rows.map((r) => ({
			id: r.id,
			userId: r.userId,
			scope: r.scope,
			reason: r.reason,
			startsAt: r.startsAt,
			endsAt: r.endsAt,
			createdBy: r.createdById,
			reportId: r.reportId
		}));
		try {
			await this.cache.set(userId, loaded.map(toCache), CACHE_TTL_SECONDS);
		} catch (error) {
			this.logger.warn(`Restriction cache write failed: ${(error as Error).message}`);
		}
		return loaded;
	}
}

function toCache(r: LoadedRestriction): CachedRestriction {
	return {
		id: r.id,
		scope: r.scope,
		reason: r.reason,
		startsAt: r.startsAt.toISOString(),
		endsAt: r.endsAt?.toISOString() ?? null,
		createdBy: r.createdBy,
		reportId: r.reportId
	};
}

function fromCache(userId: string, r: CachedRestriction): LoadedRestriction {
	return {
		id: r.id,
		userId,
		scope: r.scope,
		reason: r.reason,
		startsAt: new Date(r.startsAt),
		endsAt: r.endsAt ? new Date(r.endsAt) : null,
		createdBy: r.createdBy,
		reportId: r.reportId ?? null
	};
}
