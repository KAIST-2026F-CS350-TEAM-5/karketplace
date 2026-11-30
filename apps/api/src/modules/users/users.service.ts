import { Injectable } from '@nestjs/common';
import type { CurrentUser, UserSummary } from '@karketplace/contracts';
import { unauthenticated } from '../../common/errors/app-error.js';
import { RestrictionPolicy } from './restriction-policy.service.js';
import { UserRepository, type UserRecord } from './user.repository.js';
import { currentUserView, userSummaryView } from './users.views.js';

export type { UserRecord } from './user.repository.js';
export { canSignIn } from './users.policy.js';

/**
 * The users module's read face; other modules call this, never the repository, and take the
 * record type and the `canSignIn` rule from this file. Account writes (sign-up, verification,
 * password, role) are in `AccountsService`, used by auth.
 */
@Injectable()
export class UsersService {
	/** For modules that load user rows themselves: the contract's `UserSummary` of one. */
	static readonly toSummary = userSummaryView;

	constructor(
		private readonly users: UserRepository,
		private readonly restrictions: RestrictionPolicy
	) {}

	findById(id: string): Promise<UserRecord | null> {
		return this.users.findById(id);
	}

	/** `email` normalized (trimmed, lower-case). */
	findByEmail(email: string): Promise<UserRecord | null> {
		return this.users.findByEmail(email);
	}

	/** Records by id, one query; ids without a user are absent. */
	findManyByIds(ids: readonly string[]): Promise<UserRecord[]> {
		return this.users.findManyByIds(ids);
	}

	/** Summaries by id; ids without a user are absent from the map. */
	async summaries(ids: readonly string[]): Promise<Map<string, UserSummary>> {
		const rows = await this.users.findManyByIds(ids);
		return new Map(rows.map((u) => [u.id, userSummaryView(u)]));
	}

	/**
	 * `GET /me`: the account with the restrictions in force now. UNAUTHENTICATED when the account
	 * is gone (a session that outlived it).
	 */
	async currentUser(id: string): Promise<CurrentUser> {
		const user = await this.users.findById(id);
		if (!user) throw unauthenticated();
		return this.toCurrentUser(user);
	}

	async toCurrentUser(user: UserRecord): Promise<CurrentUser> {
		return currentUserView(user, await this.restrictions.activeRestrictions(user.id));
	}
}
