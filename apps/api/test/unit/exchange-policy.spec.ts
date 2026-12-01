import { describe, expect, it } from 'vitest';
import {
	agreedOverdueBefore,
	cancelCheck,
	completionWindowOpen,
	confirmCheck,
	confirmationOf,
	decideArrangement,
	reviseCheck,
	type TransactionFacts
} from '../../src/modules/exchange/exchange.policy.js';

const provider = { userId: 'provider' };
const receiver = { userId: 'receiver' };
const proposed: TransactionFacts = {
	status: 'PROPOSED',
	providerId: provider.userId,
	receiverId: receiver.userId,
	providerConfirmedAt: null,
	receiverConfirmedAt: null
};
const agreed: TransactionFacts = { ...proposed, status: 'AGREED' };
const proposal = { status: 'PROPOSED', proposedById: provider.userId } as const;

describe('FR-EX-02: only the intended participant can answer a proposal', () => {
	it('lets the recipient accept or reject and the sender withdraw', () => {
		expect(decideArrangement('accept', proposal, proposed, receiver)).toEqual({
			ok: true,
			to: 'ACCEPTED'
		});
		expect(decideArrangement('reject', proposal, proposed, receiver)).toEqual({
			ok: true,
			to: 'REJECTED'
		});
		expect(decideArrangement('withdraw', proposal, proposed, provider)).toEqual({
			ok: true,
			to: 'CANCELED'
		});
		expect(decideArrangement('accept', proposal, proposed, provider)).toMatchObject({
			ok: false,
			code: 'FORBIDDEN'
		});
		expect(decideArrangement('reject', proposal, proposed, { userId: 'other' })).toMatchObject({
			ok: false,
			code: 'FORBIDDEN'
		});
	});
});

describe('FR-TRANS-03/07: both participants confirm a reservation once', () => {
	it('records only the caller and freezes proposals after their first confirmation', () => {
		const firstAt = new Date('2026-12-01T02:00:00Z');
		const secondAt = new Date('2026-12-01T02:10:00Z');
		const first = confirmationOf(agreed, receiver.userId, firstAt);
		expect(first).toEqual({ both: false, providerConfirmedAt: null, receiverConfirmedAt: firstAt });
		const confirming = { ...agreed, receiverConfirmedAt: firstAt };
		expect(confirmCheck(confirming, receiver.userId)).toEqual({ ok: 'noop' });
		expect(reviseCheck(confirming)).toMatchObject({ ok: false, code: 'CONFLICT' });
		expect(confirmationOf(confirming, provider.userId, secondAt)).toEqual({
			both: true,
			providerConfirmedAt: secondAt,
			receiverConfirmedAt: firstAt
		});
		expect(cancelCheck({ ...confirming, status: 'COMPLETED' })).toMatchObject({
			ok: false,
			code: 'CONFLICT'
		});
	});

	it('uses the agreed time plus 24 hours for the overdue deadline', () => {
		const now = new Date('2026-12-01T02:00:00Z');
		const deadline = agreedOverdueBefore(now);
		expect(deadline.toISOString()).toBe('2026-11-30T02:00:00.000Z');
		expect(completionWindowOpen(deadline, now)).toBe(true);
		expect(completionWindowOpen(new Date(deadline.getTime() - 1), now)).toBe(false);
	});
});
