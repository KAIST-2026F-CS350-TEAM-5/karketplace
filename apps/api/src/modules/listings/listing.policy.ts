/**
 * Listing rules, pure (no I/O). A listing is created AVAILABLE; every later change to it, edits
 * included, goes through `LISTING_TRANSITIONS`: one row per action naming who may trigger it and,
 * per current status, the status it leads to. The messages are those the route comments in
 * `packages/contracts/src/routes.ts` list.
 *
 *   action               by       AVAILABLE   RESERVED    COMPLETED   REMOVED
 *   edit                 owner    AVAILABLE   RESERVED    ✗           ✗
 *   completeExternally   owner    COMPLETED   ✗           ✗           ✗
 *   remove               owner    REMOVED     REMOVED     REMOVED     ✗
 *   removeByAdmin        admin    REMOVED     REMOVED     REMOVED     ✗
 *   reserve              system   RESERVED    ✗           ✗           ✗
 *   release              system   ✗           AVAILABLE   ✗           (no change)
 *   complete             system   ✗           COMPLETED   ✗           (no change)
 *
 * "system" is code acting after its own checks rather than a signed-in user, for the moves SDD
 * 5.5.1 ties to an exchange: reserving when a proposal is accepted, releasing when the exchange
 * is canceled, completing when both participants confirm. No route makes these moves yet.
 * "(no change)" accepts the call without writing: a REMOVED listing stays removed when its
 * exchange is canceled or completed.
 */
import type { ExchangeType, ListingStatus } from '@karketplace/contracts';

export type ListingAction =
	| 'edit'
	| 'completeExternally'
	| 'remove'
	| 'removeByAdmin'
	| 'reserve'
	| 'release'
	| 'complete';

type ListingActorRole = 'OWNER' | 'ADMIN' | 'SYSTEM';

/** Who is acting: a signed-in user (owner or not, admin or not) or the system. */
export type ListingActor = { kind: 'user'; id: string; isAdmin: boolean } | { kind: 'system' };

export const SYSTEM_ACTOR: ListingActor = { kind: 'system' };

/** The action is accepted but changes nothing (no write, no version bump, no event). */
const NO_CHANGE = 'NO_CHANGE';

interface TransitionRule {
	readonly by: readonly ListingActorRole[];
	readonly from: Readonly<Partial<Record<ListingStatus, ListingStatus | typeof NO_CHANGE>>>;
	/** FORBIDDEN message when the actor has none of the `by` roles. */
	readonly forbidden: string;
	/** CONFLICT message when the current status has no entry in `from`. */
	readonly conflict: (from: ListingStatus) => string;
}

const ADMIN_ONLY = 'Only administrators can use moderation tools.';
const SYSTEM_ONLY = 'This change can only be made by an exchange.';
const ALREADY_REMOVED = 'This listing is already removed.';

const LISTING_TRANSITIONS: Readonly<Record<ListingAction, TransitionRule>> = {
	edit: {
		by: ['OWNER'],
		from: { AVAILABLE: 'AVAILABLE', RESERVED: 'RESERVED' },
		forbidden: 'Only the owner can edit this listing.',
		conflict: (from) =>
			from === 'COMPLETED'
				? 'A completed listing can no longer be edited.'
				: 'A removed listing can no longer be edited.'
	},
	completeExternally: {
		by: ['OWNER'],
		from: { AVAILABLE: 'COMPLETED' },
		forbidden: 'Only the owner can close this listing.',
		conflict: (from) =>
			from === 'RESERVED'
				? 'This listing is reserved. Complete or cancel the exchange instead.'
				: 'Only available listings can be marked completed.'
	},
	remove: {
		by: ['OWNER'],
		from: { AVAILABLE: 'REMOVED', RESERVED: 'REMOVED', COMPLETED: 'REMOVED' },
		forbidden: 'Only the owner can remove this listing.',
		conflict: () => ALREADY_REMOVED
	},
	removeByAdmin: {
		by: ['ADMIN'],
		from: { AVAILABLE: 'REMOVED', RESERVED: 'REMOVED', COMPLETED: 'REMOVED' },
		forbidden: ADMIN_ONLY,
		conflict: () => ALREADY_REMOVED
	},
	reserve: {
		by: ['SYSTEM'],
		from: { AVAILABLE: 'RESERVED' },
		forbidden: SYSTEM_ONLY,
		conflict: () => 'This listing is no longer available, so the proposal cannot be accepted.'
	},
	release: {
		by: ['SYSTEM'],
		from: { RESERVED: 'AVAILABLE', REMOVED: NO_CHANGE },
		forbidden: SYSTEM_ONLY,
		conflict: () => 'This listing is not reserved.'
	},
	complete: {
		by: ['SYSTEM'],
		from: { RESERVED: 'COMPLETED', REMOVED: NO_CHANGE },
		forbidden: SYSTEM_ONLY,
		conflict: () => 'Only a reserved listing can be completed by an exchange.'
	}
};

export type Decision =
	| { outcome: 'move'; from: ListingStatus; to: ListingStatus }
	| { outcome: 'unchanged' }
	| { outcome: 'forbidden'; message: string }
	| { outcome: 'conflict'; message: string };

function rolesOf(actor: ListingActor, ownerId: string): ListingActorRole[] {
	if (actor.kind === 'system') return ['SYSTEM'];
	const roles: ListingActorRole[] = [];
	if (actor.id === ownerId) roles.push('OWNER');
	if (actor.isAdmin) roles.push('ADMIN');
	return roles;
}

/** Step 1: may this actor trigger the action at all? (Checked before restrictions and state.) */
export function authorize(
	action: ListingAction,
	ownerId: string,
	actor: ListingActor
): { ok: true } | { ok: false; message: string } {
	const rule = LISTING_TRANSITIONS[action];
	return rolesOf(actor, ownerId).some((role) => rule.by.includes(role))
		? { ok: true }
		: { ok: false, message: rule.forbidden };
}

/** Step 2: where does the action lead from the current status? */
export function transition(action: ListingAction, from: ListingStatus): Decision {
	const rule = LISTING_TRANSITIONS[action];
	const to = rule.from[from];
	if (to === undefined) return { outcome: 'conflict', message: rule.conflict(from) };
	if (to === NO_CHANGE) return { outcome: 'unchanged' };
	return { outcome: 'move', from, to };
}

/** Both steps. */
export function decide(
	action: ListingAction,
	listing: { status: ListingStatus; ownerId: string },
	actor: ListingActor
): Decision {
	const allowed = authorize(action, listing.ownerId, actor);
	if (!allowed.ok) return { outcome: 'forbidden', message: allowed.message };
	return transition(action, listing.status);
}

/* ---------- reading ---------- */

/** What the browse page shows (BR-05): completed and removed listings are never listed. */
export const SEARCHABLE_STATUSES: readonly ListingStatus[] = ['AVAILABLE', 'RESERVED'];

/**
 * `getListing`: REMOVED listings are visible to their owner and administrators only; COMPLETED
 * ones stay readable.
 */
export function isVisibleTo(
	listing: { status: ListingStatus; ownerId: string },
	viewer: { id: string; isAdmin: boolean }
): boolean {
	return listing.status !== 'REMOVED' || listing.ownerId === viewer.id || viewer.isAdmin;
}

/* ---------- writing ---------- */

/** Stored sort key: a giveaway counts as price 0 in filters and sorts. */
export function sortPriceOf(exchangeType: ExchangeType, price: number | null): number {
	return exchangeType === 'GIVEAWAY' ? 0 : (price ?? 0);
}

/** A blank image description becomes the listing title. */
export function altOrTitle(alt: string, title: string): string {
	const trimmed = alt.trim();
	return trimmed === '' ? title : trimmed;
}

export const LISTING_MESSAGES = {
	notFound: 'This listing does not exist.',
	removed: 'This listing was removed and is no longer available.',
	/** An edit whose `If-Match` is not the current version (the edit form keeps what was typed). */
	stale:
		'This listing changed since you opened it. Your edits are kept; review the latest version and save again.',
	/** A status change that another change got to between reading and writing the listing. */
	overtaken: 'This listing changed in the meantime. Reload it and try again.',
	invalidSummary: 'Some details are missing or invalid. The listing was not published.',
	imagesNotReady: 'One or more photos have not finished uploading.'
} as const;
