/**
 * Restrictions end by the clock (every check compares `endsAt` with now), so nothing needs
 * writing when one runs out. This job only tells open tabs: for each restriction whose `endsAt`
 * passed since the previous run it publishes `user.restrictionExpired` (→ `account.updated` and
 * `conversation.updated`, and the restriction cache entry is dropped). The previous run's time is
 * kept in Valkey (`kp:job:restriction-expiry:since`).
 */
import { Inject, Injectable } from '@nestjs/common';
import type { Valkey } from 'iovalkey';
import { EventBus } from '../../common/events/event-bus.js';
import { PrismaRepository } from '../../common/persistence/prisma-repository.js';
import { VALKEY } from '../../infrastructure/valkey/valkey.providers.js';

/** On the very first run, look back this far. */
const FIRST_LOOKBACK_MS = 10 * 60 * 1000;

export abstract class EndedRestrictionRepository {
	/** Unrevoked restrictions with `after < endsAt <= until`. */
	abstract endedBetween(after: Date, until: Date): Promise<{ id: string; userId: string }[]>;
}

@Injectable()
export class PrismaEndedRestrictionRepository
	extends PrismaRepository
	implements EndedRestrictionRepository
{
	endedBetween(after: Date, until: Date): Promise<{ id: string; userId: string }[]> {
		return this.db.userRestriction.findMany({
			where: { revokedAt: null, endsAt: { gt: after, lte: until } },
			select: { id: true, userId: true }
		});
	}
}

/** Where the job resumes from (port; Valkey adapter below). */
export abstract class JobCheckpoint {
	abstract get(job: string): Promise<Date | null>;
	abstract set(job: string, at: Date): Promise<void>;
}

@Injectable()
export class ValkeyJobCheckpoint extends JobCheckpoint {
	constructor(@Inject(VALKEY) private readonly valkey: Valkey) {
		super();
	}

	async get(job: string): Promise<Date | null> {
		const raw = await this.valkey.get(`kp:job:${job}:since`);
		const at = raw ? new Date(raw) : null;
		return at && Number.isFinite(at.getTime()) ? at : null;
	}

	async set(job: string, at: Date): Promise<void> {
		await this.valkey.set(`kp:job:${job}:since`, at.toISOString());
	}
}

@Injectable()
export class RestrictionExpiryService {
	static readonly JOB = 'restriction-expiry';

	constructor(
		private readonly restrictions: EndedRestrictionRepository,
		private readonly checkpoint: JobCheckpoint,
		private readonly events: EventBus
	) {}

	/** Returns how many expiries were announced. */
	async announceExpired(now: Date = new Date()): Promise<number> {
		const since =
			(await this.checkpoint.get(RestrictionExpiryService.JOB)) ??
			new Date(now.getTime() - FIRST_LOOKBACK_MS);
		if (since >= now) return 0;
		const ended = await this.restrictions.endedBetween(since, now);
		for (const r of ended) {
			await this.events.publish('user.restrictionExpired', {
				restrictionId: r.id,
				userId: r.userId
			});
		}
		await this.checkpoint.set(RestrictionExpiryService.JOB, now);
		return ended.length;
	}
}
