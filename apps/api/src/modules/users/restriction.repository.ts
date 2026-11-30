/**
 * Read side of restrictions for the policy. Writes belong to moderation, which calls
 * `RestrictionPolicy.restrictionsChanged(userId)` after it changes them.
 */
import type { UserRestriction } from '../../generated/prisma/client.js';

export type RestrictionRecord = UserRestriction;

export abstract class RestrictionRepository {
	/** Not revoked and not ended at `now` (may include ones that start later). */
	abstract findUnexpired(userId: string, now: Date): Promise<RestrictionRecord[]>;
}
