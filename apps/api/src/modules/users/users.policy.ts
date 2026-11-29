/** Account rules, pure (no I/O). */
import type { UserRecord } from './user.repository.js';

/**
 * A signed-up account that verified its email: it may sign in and keep a session, get a reset
 * code, and be made an administrator. Anything else is still waiting for verification.
 */
export function canSignIn(user: Pick<UserRecord, 'status' | 'verifiedAt'>): boolean {
	return user.status === 'ACTIVE' && user.verifiedAt !== null;
}
