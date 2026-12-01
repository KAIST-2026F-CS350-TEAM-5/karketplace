/**
 * Item request rules, pure (no I/O). Every change to an existing request goes through
 * `REQUEST_TRANSITIONS` by way of `decide`: one row per action naming who may trigger it and, per
 * current status, the status and close reason it leads to. The messages are those the route
 * comments in `packages/contracts/src/routes.ts` list.
 *
 *   action          by         ACTIVE                         FULFILLED  CANCELED   REMOVED
 *   edit            requester  ACTIVE (no close reason)       ✗          ✗          ✗
 *   fulfill         requester  FULFILLED, FULFILLED_BY_OWNER  ✗          ✗          ✗
 *   cancel          requester  CANCELED, CANCELED_BY_OWNER    ✗          ✗          ✗
 *   remove          requester  REMOVED, REMOVED               REMOVED    REMOVED    ✗
 *   removeByAdmin   admin      REMOVED, REMOVED               REMOVED    REMOVED    ✗
 *   expire          system     CANCELED, EXPIRED              ✗          ✗          ✗
 *
 * Decisions use the *effective* state (`effectiveState`): an ACTIVE request whose deadline day
 * (Korea time) has ended counts as CANCELED / EXPIRED from that moment, before `expire` writes it,
 * so no read or change ever treats it as ACTIVE.
 */
import {
	deadlineEndsAt,
	type IsoDate,
	type RequestCloseReason,
	type RequestStatus
} from '@karketplace/contracts';

export type RequestAction = 'edit' | 'fulfill' | 'cancel' | 'remove' | 'removeByAdmin' | 'expire';

type RequestActorRole = 'REQUESTER' | 'ADMIN' | 'SYSTEM';

/** Who is acting: a signed-in user (requester or not, admin or not) or the service itself. */
export type RequestActor = { kind: 'user'; id: string; isAdmin: boolean } | { kind: 'system' };

/** The service, which expires requests whose deadline has passed. */
export const SYSTEM_REQUEST_ACTOR: RequestActor = { kind: 'system' };

export interface RequestState {
	readonly status: RequestStatus;
	readonly closeReason: RequestCloseReason | null;
}

interface TransitionRule {
	readonly by: readonly RequestActorRole[];
	readonly from: Readonly<Partial<Record<RequestStatus, RequestState>>>;
	/** FORBIDDEN message when the actor has none of the `by` roles. */
	readonly forbidden: string;
	/** CONFLICT message when the current status has no entry in `from`. */
	readonly conflict: (from: RequestState) => string;
}

/** Names the state a request is in; one past its deadline has expired rather than been canceled. */
const already = (from: RequestState) =>
	from.closeReason === 'EXPIRED'
		? 'This request has expired.'
		: `This request is already ${from.status.toLowerCase()}.`;
const ALREADY_REMOVED = 'This request is already removed.';
const REMOVED: RequestState = { status: 'REMOVED', closeReason: 'REMOVED' };

const REQUEST_TRANSITIONS: Readonly<Record<RequestAction, TransitionRule>> = {
	edit: {
		by: ['REQUESTER'],
		from: { ACTIVE: { status: 'ACTIVE', closeReason: null } },
		forbidden: 'Only the requester can edit this request.',
		conflict: already
	},
	fulfill: {
		by: ['REQUESTER'],
		from: { ACTIVE: { status: 'FULFILLED', closeReason: 'FULFILLED_BY_OWNER' } },
		forbidden: 'Only the requester can close this request.',
		conflict: already
	},
	cancel: {
		by: ['REQUESTER'],
		from: { ACTIVE: { status: 'CANCELED', closeReason: 'CANCELED_BY_OWNER' } },
		forbidden: 'Only the requester can cancel this request.',
		conflict: already
	},
	remove: {
		by: ['REQUESTER'],
		from: { ACTIVE: REMOVED, FULFILLED: REMOVED, CANCELED: REMOVED },
		forbidden: 'Only the requester can delete this request.',
		conflict: () => ALREADY_REMOVED
	},
	removeByAdmin: {
		by: ['ADMIN'],
		from: { ACTIVE: REMOVED, FULFILLED: REMOVED, CANCELED: REMOVED },
		forbidden: 'Only administrators can use moderation tools.',
		conflict: () => ALREADY_REMOVED
	},
	expire: {
		by: ['SYSTEM'],
		from: { ACTIVE: { status: 'CANCELED', closeReason: 'EXPIRED' } },
		forbidden: 'A request expires only when its deadline passes.',
		conflict: () => 'Only an active request can expire.'
	}
};

export type RequestDecision =
	| {
			outcome: 'move';
			from: RequestStatus;
			to: RequestStatus;
			closeReason: RequestCloseReason | null;
	  }
	| { outcome: 'forbidden'; message: string }
	| { outcome: 'conflict'; message: string };

function rolesOf(actor: RequestActor, requesterId: string | null): RequestActorRole[] {
	if (actor.kind === 'system') return ['SYSTEM'];
	const roles: RequestActorRole[] = [];
	if (actor.id === requesterId) roles.push('REQUESTER');
	if (actor.isAdmin) roles.push('ADMIN');
	return roles;
}

/**
 * May `actor` take `action` at all (FORBIDDEN, checked first so a stranger learns nothing about
 * the state), and where does it lead from the request's effective state (CONFLICT when nowhere)?
 * `requesterId` is `null` for a decision about every request in a state at once, whoever asked
 * for them; nobody is their requester then.
 */
export function decide(
	action: RequestAction,
	request: { requesterId: string | null } & RequestState,
	actor: RequestActor
): RequestDecision {
	const rule = REQUEST_TRANSITIONS[action];
	if (!rolesOf(actor, request.requesterId).some((role) => rule.by.includes(role))) {
		return { outcome: 'forbidden', message: rule.forbidden };
	}
	const target = rule.from[request.status];
	if (!target) return { outcome: 'conflict', message: rule.conflict(request) };
	return {
		outcome: 'move',
		from: request.status,
		to: target.status,
		closeReason: target.closeReason
	};
}

/* ---------- time ---------- */

/** Whether the deadline day (Korea time) has ended at `now`; never without a deadline. */
function isPastDeadline(deadline: IsoDate | null, now: Date): boolean {
	return deadline !== null && deadlineEndsAt(deadline).getTime() < now.getTime();
}

/**
 * The state every read and decision uses: an ACTIVE request past its deadline day is CANCELED /
 * EXPIRED even while its row still says ACTIVE.
 */
export function effectiveState(
	request: {
		status: RequestStatus;
		closeReason: RequestCloseReason | null;
		deadline: IsoDate | null;
	},
	now: Date
): RequestState {
	if (request.status === 'ACTIVE' && isPastDeadline(request.deadline, now)) {
		return { status: 'CANCELED', closeReason: 'EXPIRED' };
	}
	return { status: request.status, closeReason: request.closeReason };
}

/* ---------- reading ---------- */

/** `getRequest`: REMOVED requests are visible to their requester and administrators only. */
export function isVisibleTo(
	request: { status: RequestStatus; requesterId: string },
	viewer: { id: string; isAdmin: boolean }
): boolean {
	return request.status !== 'REMOVED' || request.requesterId === viewer.id || viewer.isAdmin;
}

export const REQUEST_MESSAGES = {
	notFound: 'This request does not exist.',
	removed: 'This request was removed and is no longer available.',
	ownRequest: 'You cannot respond to your own request.',
	closed: 'This request is closed and no longer accepts responses.',
	requesterBlocked: 'The requester cannot receive messages right now.'
} as const;

export function responseDecision(
	request: { requesterId: string; status: RequestStatus },
	responderId: string
): { ok: true } | { ok: false; code: 'FORBIDDEN' | 'CONFLICT'; message: string } {
	if (request.requesterId === responderId) {
		return { ok: false, code: 'FORBIDDEN', message: REQUEST_MESSAGES.ownRequest };
	}
	if (request.status !== 'ACTIVE') {
		return { ok: false, code: 'CONFLICT', message: REQUEST_MESSAGES.closed };
	}
	return { ok: true };
}
