import { LISTING_STATUSES, type ListingStatus } from '@karketplace/contracts';
import { describe, expect, it } from 'vitest';
import {
	altOrTitle,
	decide,
	isVisibleTo,
	SEARCHABLE_STATUSES,
	sortPriceOf,
	SYSTEM_ACTOR,
	type ListingAction,
	type ListingActor
} from '../../src/modules/listings/listing.policy.js';

const OWNER_ID = 'owner-1';
const owner: ListingActor = { kind: 'user', id: OWNER_ID, isAdmin: false };
const student: ListingActor = { kind: 'user', id: 'student-2', isAdmin: false };
const admin: ListingActor = { kind: 'user', id: 'admin-3', isAdmin: true };

const at = (status: ListingStatus) => ({ status, ownerId: OWNER_ID });

/**
 * SDD 5.5.1, written out per action and status: the status the action leads to, `same` when it is
 * accepted without a change, or `refused` (CONFLICT).
 */
const EXPECTED: Record<ListingAction, Record<ListingStatus, ListingStatus | 'same' | 'refused'>> = {
	edit: { AVAILABLE: 'AVAILABLE', RESERVED: 'RESERVED', COMPLETED: 'refused', REMOVED: 'refused' },
	completeExternally: {
		AVAILABLE: 'COMPLETED',
		RESERVED: 'refused',
		COMPLETED: 'refused',
		REMOVED: 'refused'
	},
	remove: { AVAILABLE: 'REMOVED', RESERVED: 'REMOVED', COMPLETED: 'REMOVED', REMOVED: 'refused' },
	removeByAdmin: {
		AVAILABLE: 'REMOVED',
		RESERVED: 'REMOVED',
		COMPLETED: 'REMOVED',
		REMOVED: 'refused'
	},
	reserve: { AVAILABLE: 'RESERVED', RESERVED: 'refused', COMPLETED: 'refused', REMOVED: 'refused' },
	release: { AVAILABLE: 'refused', RESERVED: 'AVAILABLE', COMPLETED: 'refused', REMOVED: 'same' },
	complete: { AVAILABLE: 'refused', RESERVED: 'COMPLETED', COMPLETED: 'refused', REMOVED: 'same' }
};

/** Who may trigger each action at all. */
const ACTOR_FOR: Record<ListingAction, ListingActor> = {
	edit: owner,
	completeExternally: owner,
	remove: owner,
	removeByAdmin: admin,
	reserve: SYSTEM_ACTOR,
	release: SYSTEM_ACTOR,
	complete: SYSTEM_ACTOR
};

function outcome(action: ListingAction, status: ListingStatus, actor = ACTOR_FOR[action]) {
	const decision = decide(action, at(status), actor);
	switch (decision.outcome) {
		case 'move':
			return decision.to;
		case 'unchanged':
			return 'same';
		case 'conflict':
			return 'refused';
		case 'forbidden':
			return `forbidden: ${decision.message}`;
	}
}

describe('SDD 5.5.1: every listing action follows the state table', () => {
	for (const action of Object.keys(EXPECTED) as ListingAction[]) {
		it(`${action} from each status`, () => {
			const actual = Object.fromEntries(LISTING_STATUSES.map((s) => [s, outcome(action, s)]));
			expect(actual).toEqual(EXPECTED[action]);
		});
	}

	it('names where the move comes from', () => {
		expect(decide('remove', at('RESERVED'), owner)).toEqual({
			outcome: 'move',
			from: 'RESERVED',
			to: 'REMOVED'
		});
	});
});

describe('FR-LIST-05: the owner edits and removes a listing', () => {
	it('keeps the status of an edited available or reserved listing', () => {
		expect(outcome('edit', 'AVAILABLE')).toBe('AVAILABLE');
		expect(outcome('edit', 'RESERVED')).toBe('RESERVED');
	});

	it('explains why a completed or removed listing cannot be edited', () => {
		expect(decide('edit', at('COMPLETED'), owner)).toEqual({
			outcome: 'conflict',
			message: 'A completed listing can no longer be edited.'
		});
		expect(decide('edit', at('REMOVED'), owner)).toEqual({
			outcome: 'conflict',
			message: 'A removed listing can no longer be edited.'
		});
	});

	it('removes a listing in any status but removed, once', () => {
		expect(decide('remove', at('REMOVED'), owner)).toEqual({
			outcome: 'conflict',
			message: 'This listing is already removed.'
		});
	});
});

describe('FR-LIST-06: the owner marks an available listing completed elsewhere', () => {
	it('completes an available listing', () => {
		expect(outcome('completeExternally', 'AVAILABLE')).toBe('COMPLETED');
	});

	it('sends a reserved listing to its exchange instead', () => {
		expect(decide('completeExternally', at('RESERVED'), owner)).toEqual({
			outcome: 'conflict',
			message: 'This listing is reserved. Complete or cancel the exchange instead.'
		});
	});

	it('refuses a listing that is no longer available', () => {
		for (const status of ['COMPLETED', 'REMOVED'] as const) {
			expect(decide('completeExternally', at(status), owner)).toEqual({
				outcome: 'conflict',
				message: 'Only available listings can be marked completed.'
			});
		}
	});
});

describe('FR-LIST-07: a student cannot change a listing of another student (BR-03)', () => {
	it('refuses every owner action to another student, before looking at the status', () => {
		for (const status of LISTING_STATUSES) {
			expect(outcome('edit', status, student)).toBe(
				'forbidden: Only the owner can edit this listing.'
			);
			expect(outcome('remove', status, student)).toBe(
				'forbidden: Only the owner can remove this listing.'
			);
			expect(outcome('completeExternally', status, student)).toBe(
				'forbidden: Only the owner can close this listing.'
			);
		}
	});

	it('lets an administrator remove, and only through the moderation action', () => {
		expect(outcome('removeByAdmin', 'AVAILABLE', admin)).toBe('REMOVED');
		expect(outcome('edit', 'AVAILABLE', admin)).toBe(
			'forbidden: Only the owner can edit this listing.'
		);
		expect(outcome('remove', 'AVAILABLE', admin)).toBe(
			'forbidden: Only the owner can remove this listing.'
		);
		expect(outcome('completeExternally', 'AVAILABLE', admin)).toBe(
			'forbidden: Only the owner can close this listing.'
		);
	});

	it('keeps the moderation removal for administrators, even against the owner', () => {
		expect(outcome('removeByAdmin', 'AVAILABLE', owner)).toBe(
			'forbidden: Only administrators can use moderation tools.'
		);
	});

	it('leaves reservation, release and exchange completion to the exchange', () => {
		for (const action of ['reserve', 'release', 'complete'] as const) {
			for (const actor of [owner, admin]) {
				expect(outcome(action, 'RESERVED', actor)).toBe(
					'forbidden: This change can only be made by an exchange.'
				);
			}
		}
	});
});

describe('BR-05: completed and removed listings are not offered as available', () => {
	it('searches available and reserved listings only', () => {
		expect([...SEARCHABLE_STATUSES].sort()).toEqual(['AVAILABLE', 'RESERVED']);
	});

	it('shows a removed listing only to its owner and administrators', () => {
		const removed = at('REMOVED');
		expect(isVisibleTo(removed, { id: OWNER_ID, isAdmin: false })).toBe(true);
		expect(isVisibleTo(removed, { id: 'admin-3', isAdmin: true })).toBe(true);
		expect(isVisibleTo(removed, { id: 'student-2', isAdmin: false })).toBe(false);
	});

	it('keeps completed, reserved and available listings readable by everyone', () => {
		for (const status of ['AVAILABLE', 'RESERVED', 'COMPLETED'] as const) {
			expect(isVisibleTo(at(status), { id: 'student-2', isAdmin: false })).toBe(true);
		}
	});
});

describe('FR-DISC-03: price filters and sorts count a giveaway as 0 won', () => {
	it('sorts a sale by its price and a giveaway at 0', () => {
		expect(sortPriceOf('SALE', 12_000)).toBe(12_000);
		expect(sortPriceOf('GIVEAWAY', null)).toBe(0);
		expect(sortPriceOf('GIVEAWAY', 5_000)).toBe(0);
	});
});

describe('SDD 5.3.2: every photo of a listing has a description (alt)', () => {
	it('keeps a description, trimmed', () => {
		expect(altOrTitle('  Back of the lamp ', 'Desk lamp')).toBe('Back of the lamp');
	});

	it('uses the listing title for a blank one', () => {
		expect(altOrTitle('', 'Desk lamp')).toBe('Desk lamp');
		expect(altOrTitle('   ', 'Desk lamp')).toBe('Desk lamp');
	});
});
