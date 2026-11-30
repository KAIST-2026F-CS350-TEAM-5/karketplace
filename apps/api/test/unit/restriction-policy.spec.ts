import type { RestrictionScope } from '@karketplace/contracts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { EventBus } from '../../src/common/events/event-bus.js';
import { RestrictionPolicy } from '../../src/modules/users/restriction-policy.service.js';
import {
	blockingRestriction,
	blocks,
	restrictionsInForce,
	isInForce,
	isSuspended,
	restrictedMessage,
	type RestrictionFacts
} from '../../src/modules/users/restriction.policy.js';
import { startAccounts, type Accounts } from './support/accounts.js';

const now = new Date('2026-11-20T03:00:00Z');
const hoursFromNow = (hours: number) => new Date(now.getTime() + hours * 3_600_000);

function restriction(scope: RestrictionScope, facts: Partial<RestrictionFacts> = {}) {
	return {
		scope,
		reason: 'Repeated spam listings',
		startsAt: hoursFromNow(-1),
		endsAt: hoursFromNow(24),
		revokedAt: null,
		...facts
	};
}

describe('BR-10: a restriction is in force from its start until it ends or is lifted', () => {
	it('counts a started, unended, unrevoked restriction', () => {
		expect(isInForce(restriction('COMMUNICATE'), now)).toBe(true);
		expect(isInForce(restriction('ALL', { endsAt: null }), now)).toBe(true);
		expect(isInForce(restriction('ALL', { startsAt: now }), now)).toBe(true);
	});

	it('ignores one that starts later, has ended or was lifted', () => {
		expect(isInForce(restriction('ALL', { startsAt: hoursFromNow(1) }), now)).toBe(false);
		expect(isInForce(restriction('ALL', { endsAt: now }), now)).toBe(false);
		expect(isInForce(restriction('ALL', { revokedAt: hoursFromNow(-0.5) }), now)).toBe(false);
	});

	it('filters a list down to the ones in force', () => {
		const ended = restriction('TRANSACT', { endsAt: hoursFromNow(-0.1) });
		const active = restriction('POST_CONTENT');
		expect(restrictionsInForce([ended, active], now)).toEqual([active]);
	});
});

describe('BR-10: a restricted account cannot perform the actions of its scope', () => {
	it('blocks the action of the same scope and leaves the others', () => {
		expect(blocks('POST_CONTENT', 'POST_CONTENT')).toBe(true);
		expect(blocks('POST_CONTENT', 'COMMUNICATE')).toBe(false);
		expect(blocks('COMMUNICATE', 'TRANSACT')).toBe(false);
		expect(blocks('TRANSACT', 'TRANSACT')).toBe(true);
	});

	it('lets ALL block every action, and only ALL block reviews and reports', () => {
		for (const action of ['POST_CONTENT', 'COMMUNICATE', 'TRANSACT', 'REVIEW_OR_REPORT'] as const)
			expect(blocks('ALL', action)).toBe(true);
		for (const scope of ['POST_CONTENT', 'COMMUNICATE', 'TRANSACT'] as const)
			expect(blocks(scope, 'REVIEW_OR_REPORT')).toBe(false);
	});

	it('names the blocking restriction that lasts longest, a permanent one first', () => {
		const short = restriction('ALL', { endsAt: hoursFromNow(2) });
		const long = restriction('POST_CONTENT', { endsAt: hoursFromNow(72) });
		const permanent = restriction('POST_CONTENT', { endsAt: null });
		const other = restriction('COMMUNICATE', { endsAt: null });

		expect(blockingRestriction([short, long], 'POST_CONTENT', now)).toBe(long);
		expect(blockingRestriction([short, permanent, long], 'POST_CONTENT', now)).toBe(permanent);
		expect(blockingRestriction([other], 'POST_CONTENT', now)).toBeNull();
		expect(blockingRestriction([], 'TRANSACT', now)).toBeNull();
	});

	it('calls an account with ALL in force suspended', () => {
		expect(isSuspended([restriction('ALL')], now)).toBe(true);
		expect(isSuspended([restriction('COMMUNICATE', { endsAt: null })], now)).toBe(false);
		expect(isSuspended([restriction('ALL', { revokedAt: now })], now)).toBe(false);
	});

	it('explains the scope, the end in Korea time and the reason', () => {
		expect(
			restrictedMessage(restriction('POST_CONTENT', { endsAt: new Date('2026-11-20T06:00:00Z') }))
		).toBe(
			'Your account is restricted from posting listings and requests until Fri, Nov 20, ' +
				'3:00 PM GMT+9. Reason: Repeated spam listings'
		);
		expect(restrictedMessage(restriction('ALL', { endsAt: null, reason: 'Fraud' }))).toBe(
			'Your account is restricted from all student actions. Reason: Fraud'
		);
		expect(restrictedMessage(restriction('COMMUNICATE', { endsAt: null }))).toMatch(
			/^Your account is restricted from messaging and responding\. /
		);
		expect(restrictedMessage(restriction('TRANSACT', { endsAt: null }))).toMatch(
			/^Your account is restricted from arranging exchanges\. /
		);
	});
});

describe('BR-10: every module asks RestrictionPolicy before a guarded action', () => {
	let accounts: Accounts;
	let policy: RestrictionPolicy;
	const userId = '7d1c8c4e-3a0b-4f39-9a51-2f4b0f7f2a10';

	beforeEach(async () => {
		accounts = await startAccounts();
		policy = accounts.get(RestrictionPolicy);
	});

	afterEach(async () => {
		await accounts.close();
	});

	it('answers RESTRICTED with the wording when a restriction blocks the action', async () => {
		accounts.restrictions.add(userId, { scope: 'POST_CONTENT', reason: 'Spam' });

		await expect(policy.assertAllowed(userId, 'POST_CONTENT')).rejects.toMatchObject({
			code: 'RESTRICTED',
			message: 'Your account is restricted from posting listings and requests. Reason: Spam'
		});
		await expect(policy.assertAllowed(userId, 'COMMUNICATE')).resolves.toBeUndefined();
		expect(await policy.isBlocked(userId, 'POST_CONTENT')).toBe(true);
		expect(await policy.isSuspended(userId)).toBe(false);
	});

	it('lets a new restriction count at once when its writer reports the change', async () => {
		expect(await policy.isBlocked(userId, 'TRANSACT')).toBe(false);
		accounts.restrictions.add(userId, { scope: 'TRANSACT' });

		await policy.restrictionsChanged(userId);

		expect(await policy.isBlocked(userId, 'TRANSACT')).toBe(true);
		expect(accounts.events).toContainEqual(
			expect.objectContaining({ name: 'account.changed', payload: { userId } })
		);
	});

	it('drops the cached answer on a restriction event', async () => {
		expect(await policy.isSuspended(userId)).toBe(false);
		accounts.restrictions.add(userId, { scope: 'ALL' });

		await accounts.get(EventBus).publish('user.restricted', {
			userId,
			restrictionId: 'r-1',
			reportId: null,
			scope: 'ALL',
			endsAt: null
		});

		expect(await policy.isSuspended(userId)).toBe(true);
	});

	it('reads the database when Valkey fails', async () => {
		accounts.restrictions.add(userId, { scope: 'COMMUNICATE' });
		const down = () => Promise.reject(new Error('connect ECONNREFUSED'));
		Object.assign(accounts.valkey, { get: down, set: down, del: down });

		expect(await policy.isBlocked(userId, 'COMMUNICATE')).toBe(true);
		expect(await policy.activeRestrictions(userId)).toHaveLength(1);
		await expect(policy.restrictionsChanged(userId)).resolves.toBeUndefined();
	});
});
