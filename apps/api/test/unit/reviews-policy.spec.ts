import { describe, expect, it } from 'vitest';
import {
	createDecision,
	purgeCutoff,
	ratingSummary,
	revieweeOf,
	type ReviewedTransaction
} from '../../src/modules/reviews/reviews.policy.js';

const completed: ReviewedTransaction = {
	status: 'COMPLETED',
	providerId: 'seller',
	receiverId: 'buyer'
};

describe('FR-REV-01/03: reviews are for a completed exchange and its other participant', () => {
	it('requires completion and derives the other participant’s role', () => {
		expect(createDecision({ ...completed, status: 'AGREED' })).toMatchObject({
			ok: false,
			code: 'FORBIDDEN'
		});
		expect(createDecision(completed)).toEqual({ ok: true });
		expect(revieweeOf(completed, 'seller')).toEqual({ revieweeId: 'buyer', revieweeRole: 'BUYER' });
		expect(revieweeOf(completed, 'buyer')).toEqual({
			revieweeId: 'seller',
			revieweeRole: 'SELLER'
		});
	});
});

describe('FR-REV-05/06: public averages and delete retention', () => {
	it('rounds a populated rating and represents an empty rating separately', () => {
		expect(ratingSummary(13, 3)).toEqual({ average: 4.3, count: 3 });
		expect(ratingSummary(0, 0)).toEqual({ average: null, count: 0 });
	});

	it('sets a seven-day retention cutoff', () => {
		expect(purgeCutoff(new Date('2026-12-08T01:00:00Z')).toISOString()).toBe(
			'2026-12-01T01:00:00.000Z'
		);
	});
});
