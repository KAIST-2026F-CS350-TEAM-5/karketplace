/**
 * Restriction rules, pure (no I/O). The "Guard X" rule at the top of
 * `packages/contracts/src/routes.ts`:
 * - a restriction is in force when it is not revoked, has started and has not ended;
 * - scope X blocks action X; scope ALL blocks every action;
 * - `REVIEW_OR_REPORT` is blocked only by ALL;
 * - an account with an ALL restriction in force is "suspended" (public profile badge).
 */
import { SERVICE_TIME_ZONE, type RestrictionScope } from '@karketplace/contracts';

/** What a guarded use case asks for. */
export type GuardedAction = Exclude<RestrictionScope, 'ALL'> | 'REVIEW_OR_REPORT';

export interface RestrictionFacts {
	scope: RestrictionScope;
	reason: string;
	startsAt: Date;
	endsAt: Date | null;
	revokedAt?: Date | null;
}

export function isInForce(r: RestrictionFacts, now: Date): boolean {
	return (
		!r.revokedAt &&
		r.startsAt.getTime() <= now.getTime() &&
		(r.endsAt === null || r.endsAt.getTime() > now.getTime())
	);
}

export function restrictionsInForce<R extends RestrictionFacts>(
	restrictions: readonly R[],
	now: Date
): R[] {
	return restrictions.filter((r) => isInForce(r, now));
}

export function blocks(scope: RestrictionScope, action: GuardedAction): boolean {
	return scope === 'ALL' || (action !== 'REVIEW_OR_REPORT' && scope === action);
}

/**
 * The restriction that blocks `action`, if any. With several, the one that lasts longest (a
 * permanent one first), so the message names the real end.
 */
export function blockingRestriction<R extends RestrictionFacts>(
	restrictions: readonly R[],
	action: GuardedAction,
	now: Date
): R | null {
	const blocking = restrictionsInForce(restrictions, now).filter((r) => blocks(r.scope, action));
	if (blocking.length === 0) return null;
	return blocking.reduce((a, b) => (endValue(b) > endValue(a) ? b : a));
}

export function isSuspended(restrictions: readonly RestrictionFacts[], now: Date): boolean {
	return restrictionsInForce(restrictions, now).some((r) => r.scope === 'ALL');
}

const SCOPE_WORDING: Record<RestrictionScope, string> = {
	POST_CONTENT: 'posting listings and requests',
	COMMUNICATE: 'messaging and responding',
	TRANSACT: 'arranging exchanges',
	ALL: 'all student actions'
};

const endFormat = new Intl.DateTimeFormat('en-US', {
	timeZone: SERVICE_TIME_ZONE,
	weekday: 'short',
	month: 'short',
	day: 'numeric',
	hour: 'numeric',
	minute: '2-digit',
	timeZoneName: 'short'
});

/** "Your account is restricted from {scope wording}{ until <end>}. Reason: {reason}" */
export function restrictedMessage(r: RestrictionFacts): string {
	const until = r.endsAt ? ` until ${endFormat.format(r.endsAt)}` : '';
	return `Your account is restricted from ${SCOPE_WORDING[r.scope]}${until}. Reason: ${r.reason}`;
}

function endValue(r: RestrictionFacts): number {
	return r.endsAt === null ? Number.POSITIVE_INFINITY : r.endsAt.getTime();
}
