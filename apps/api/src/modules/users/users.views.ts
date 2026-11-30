/** Records → contract views of the users module. */
import type { CurrentUser, UserRestriction, UserSummary } from '@karketplace/contracts';
import type { LoadedRestriction } from './restriction-policy.service.js';
import type { UserRecord } from './user.repository.js';

/** `CurrentUser` (sign-in, `GET /me`) with the restrictions in force now. */
export function currentUserView(user: UserRecord, restrictions: UserRestriction[]): CurrentUser {
	return {
		id: user.id,
		displayName: user.displayName,
		email: user.email,
		role: user.role,
		verifiedAt: user.verifiedAt?.toISOString() ?? null,
		joinedAt: user.createdAt.toISOString(),
		restrictions
	};
}

export function userSummaryView(user: Pick<UserRecord, 'id' | 'displayName'>): UserSummary {
	return { id: user.id, displayName: user.displayName };
}

/** A restriction in force (never revoked, so `revokedAt` is always `null`). */
export function restrictionView(r: LoadedRestriction): UserRestriction {
	return {
		id: r.id,
		userId: r.userId,
		scope: r.scope,
		reason: r.reason,
		startsAt: r.startsAt.toISOString(),
		endsAt: r.endsAt?.toISOString() ?? null,
		createdBy: r.createdBy,
		revokedAt: null,
		reportId: r.reportId
	};
}
