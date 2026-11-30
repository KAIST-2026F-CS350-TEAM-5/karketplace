import {
	REQUEST_STATUSES,
	type RequestCloseReason,
	type RequestStatus
} from '@karketplace/contracts';
import { describe, expect, it } from 'vitest';
import {
	decide,
	effectiveState,
	isVisibleTo,
	SYSTEM_REQUEST_ACTOR,
	type RequestAction,
	type RequestActor
} from '../../src/modules/requests/request.policy.js';

const REQUESTER_ID = 'requester-1';
const requester: RequestActor = { kind: 'user', id: REQUESTER_ID, isAdmin: false };
const student: RequestActor = { kind: 'user', id: 'student-2', isAdmin: false };
const admin: RequestActor = { kind: 'user', id: 'admin-3', isAdmin: true };

const at = (status: RequestStatus) => ({ status, closeReason: null, requesterId: REQUESTER_ID });

type Expected = `${RequestStatus}/${RequestCloseReason | 'none'}` | 'refused';

/**
 * SDD 5.5.1 and 5.3.2, written out per action and status: the status and close reason the action
 * leads to, or `refused` (CONFLICT). The requester fulfils or cancels an ACTIVE request; the system
 * cancels one whose deadline day has passed; the requester or an administrator removes a request
 * in any status but REMOVED; an edit keeps an ACTIVE request ACTIVE.
 */
const EXPECTED: Record<RequestAction, Record<RequestStatus, Expected>> = {
	edit: { ACTIVE: 'ACTIVE/none', FULFILLED: 'refused', CANCELED: 'refused', REMOVED: 'refused' },
	fulfill: {
		ACTIVE: 'FULFILLED/FULFILLED_BY_OWNER',
		FULFILLED: 'refused',
		CANCELED: 'refused',
		REMOVED: 'refused'
	},
	cancel: {
		ACTIVE: 'CANCELED/CANCELED_BY_OWNER',
		FULFILLED: 'refused',
		CANCELED: 'refused',
		REMOVED: 'refused'
	},
	remove: {
		ACTIVE: 'REMOVED/REMOVED',
		FULFILLED: 'REMOVED/REMOVED',
		CANCELED: 'REMOVED/REMOVED',
		REMOVED: 'refused'
	},
	removeByAdmin: {
		ACTIVE: 'REMOVED/REMOVED',
		FULFILLED: 'REMOVED/REMOVED',
		CANCELED: 'REMOVED/REMOVED',
		REMOVED: 'refused'
	},
	expire: {
		ACTIVE: 'CANCELED/EXPIRED',
		FULFILLED: 'refused',
		CANCELED: 'refused',
		REMOVED: 'refused'
	}
};

/** Who may trigger each action at all. */
const ACTOR_FOR: Record<RequestAction, RequestActor> = {
	edit: requester,
	fulfill: requester,
	cancel: requester,
	remove: requester,
	removeByAdmin: admin,
	expire: SYSTEM_REQUEST_ACTOR
};

function outcome(action: RequestAction, status: RequestStatus, actor = ACTOR_FOR[action]) {
	const decision = decide(action, at(status), actor);
	switch (decision.outcome) {
		case 'move':
			return `${decision.to}/${decision.closeReason ?? 'none'}`;
		case 'conflict':
			return 'refused';
		case 'forbidden':
			return `forbidden: ${decision.message}`;
	}
}

describe('SDD 5.5.1: every request action follows the state table', () => {
	for (const action of Object.keys(EXPECTED) as RequestAction[]) {
		it(`${action} from each status`, () => {
			const actual = Object.fromEntries(REQUEST_STATUSES.map((s) => [s, outcome(action, s)]));
			expect(actual).toEqual(EXPECTED[action]);
		});
	}

	it('names where the move comes from', () => {
		expect(decide('remove', at('FULFILLED'), requester)).toEqual({
			outcome: 'move',
			from: 'FULFILLED',
			to: 'REMOVED',
			closeReason: 'REMOVED'
		});
	});
});

describe('BR-09: a closed request cannot be changed as if it were active', () => {
	it('names the state the request is already in', () => {
		const message = (action: RequestAction, status: RequestStatus) => {
			const decision = decide(action, at(status), ACTOR_FOR[action]);
			return decision.outcome === 'conflict' ? decision.message : decision.outcome;
		};
		expect(message('edit', 'FULFILLED')).toBe('This request is already fulfilled.');
		expect(message('fulfill', 'CANCELED')).toBe('This request is already canceled.');
		expect(message('cancel', 'REMOVED')).toBe('This request is already removed.');
		expect(message('remove', 'REMOVED')).toBe('This request is already removed.');
		expect(message('removeByAdmin', 'REMOVED')).toBe('This request is already removed.');
		expect(message('expire', 'FULFILLED')).toBe('Only an active request can expire.');
	});

	it('says that a request past its deadline has expired, not that it was canceled', () => {
		const expired = {
			requesterId: REQUESTER_ID,
			status: 'CANCELED',
			closeReason: 'EXPIRED'
		} as const;
		for (const action of ['edit', 'fulfill', 'cancel'] as const)
			expect(decide(action, expired, requester), action).toEqual({
				outcome: 'conflict',
				message: 'This request has expired.'
			});
		expect(decide('remove', expired, requester)).toMatchObject({ outcome: 'move', to: 'REMOVED' });
	});
});

describe('FR-REQ-07: no student changes or closes the request of another (BR-03)', () => {
	it('refuses another student every requester action, with its own message', () => {
		expect(
			Object.fromEntries(
				(['edit', 'fulfill', 'cancel', 'remove'] as const).map((a) => [
					a,
					outcome(a, 'ACTIVE', student)
				])
			)
		).toEqual({
			edit: 'forbidden: Only the requester can edit this request.',
			fulfill: 'forbidden: Only the requester can close this request.',
			cancel: 'forbidden: Only the requester can cancel this request.',
			remove: 'forbidden: Only the requester can delete this request.'
		});
	});

	it('checks who acts before the status, so a stranger learns nothing about it', () => {
		expect(outcome('fulfill', 'FULFILLED', student)).toBe(
			'forbidden: Only the requester can close this request.'
		);
	});

	it('lets an administrator remove only as an administrator, not through the requester routes', () => {
		expect(outcome('remove', 'ACTIVE', admin)).toBe(
			'forbidden: Only the requester can delete this request.'
		);
		expect(outcome('edit', 'ACTIVE', admin)).toBe(
			'forbidden: Only the requester can edit this request.'
		);
		expect(outcome('removeByAdmin', 'ACTIVE', admin)).toBe('REMOVED/REMOVED');
		expect(outcome('removeByAdmin', 'ACTIVE', requester)).toBe(
			'forbidden: Only administrators can use moderation tools.'
		);
	});

	it('treats an administrator who posted the request as its requester', () => {
		const ownAdmin: RequestActor = { kind: 'user', id: REQUESTER_ID, isAdmin: true };
		expect(outcome('cancel', 'ACTIVE', ownAdmin)).toBe('CANCELED/CANCELED_BY_OWNER');
	});

	it('leaves expiry to the system', () => {
		expect(outcome('expire', 'ACTIVE', requester)).toBe(
			'forbidden: A request expires only when its deadline passes.'
		);
		expect(outcome('fulfill', 'ACTIVE', SYSTEM_REQUEST_ACTOR)).toBe(
			'forbidden: Only the requester can close this request.'
		);
	});
});

describe('FR-REQ-08: a request past its deadline day counts as canceled at once', () => {
	const row = (status: RequestStatus, deadline: string | null) => ({
		status,
		closeReason: status === 'ACTIVE' ? null : ('CANCELED_BY_OWNER' as const),
		deadline
	});

	it('keeps it active until the deadline day ends in Korea', () => {
		const lastMoment = new Date('2026-11-20T14:59:59.999Z'); // 23:59:59.999 in Korea
		expect(effectiveState(row('ACTIVE', '2026-11-20'), lastMoment)).toEqual({
			status: 'ACTIVE',
			closeReason: null
		});
		const nextDay = new Date('2026-11-20T15:00:00.000Z'); // 00:00 on 21 November in Korea
		expect(effectiveState(row('ACTIVE', '2026-11-20'), nextDay)).toEqual({
			status: 'CANCELED',
			closeReason: 'EXPIRED'
		});
	});

	it('never expires a request without a deadline', () => {
		expect(effectiveState(row('ACTIVE', null), new Date('2099-01-01T00:00:00Z'))).toEqual({
			status: 'ACTIVE',
			closeReason: null
		});
	});

	it('leaves a closed request as it was closed', () => {
		const later = new Date('2027-01-01T00:00:00Z');
		expect(effectiveState(row('CANCELED', '2026-11-20'), later)).toEqual({
			status: 'CANCELED',
			closeReason: 'CANCELED_BY_OWNER'
		});
		const removed = { ...row('REMOVED', '2026-11-20'), closeReason: 'REMOVED' as const };
		expect(effectiveState(removed, later)).toEqual({ status: 'REMOVED', closeReason: 'REMOVED' });
	});
});

describe('SDD 5.4.1: a removed request is shown only to its requester and administrators', () => {
	it('hides a removed request from other students only', () => {
		const other = { id: 'student-2', isAdmin: false };
		expect(isVisibleTo(at('REMOVED'), other)).toBe(false);
		expect(isVisibleTo(at('REMOVED'), { id: REQUESTER_ID, isAdmin: false })).toBe(true);
		expect(isVisibleTo(at('REMOVED'), { id: 'admin-3', isAdmin: true })).toBe(true);
		for (const status of ['ACTIVE', 'FULFILLED', 'CANCELED'] as const)
			expect(isVisibleTo(at(status), other)).toBe(true);
	});
});
