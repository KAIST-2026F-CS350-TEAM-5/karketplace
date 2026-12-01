import { describe, expect, it } from 'vitest';
import {
	canLift,
	moderationDecision,
	reportDecision,
	restrictDecision
} from '../../src/modules/moderation/moderation.policy.js';

describe('FR-MOD-01 through FR-MOD-07: reporting and moderation', () => {
	it('accepts a report about another account and rejects a duplicate or a self-report', () => {
		expect(reportDecision('reporter', 'owner', false)).toEqual({ ok: true });
		expect(reportDecision('reporter', 'owner', true)).toMatchObject({ code: 'CONFLICT' });
		expect(reportDecision('owner', 'owner', false)).toMatchObject({ code: 'VALIDATION' });
	});

	it('allows removal of reported content while the report is open', () => {
		expect(moderationDecision('removeContent', { status: 'OPEN', targetType: 'LISTING' })).toEqual({
			ok: true
		});
		expect(
			moderationDecision('removeContent', { status: 'OPEN', targetType: 'USER' })
		).toMatchObject({
			code: 'VALIDATION'
		});
		expect(
			moderationDecision('restrict', { status: 'RESOLVED', targetType: 'LISTING' })
		).toMatchObject({
			code: 'CONFLICT'
		});
	});

	it('limits restrictions to the student involved in the report', () => {
		const report = { targetOwnerId: 'owner' };
		expect(restrictDecision(report, 'owner', { role: 'STUDENT' })).toEqual({ ok: true });
		expect(restrictDecision(report, 'owner', { role: 'ADMIN' })).toMatchObject({
			code: 'FORBIDDEN'
		});
		expect(restrictDecision(report, 'someone-else', { role: 'STUDENT' })).toMatchObject({
			code: 'VALIDATION'
		});
	});

	it('lifts only an active restriction of the reported account', () => {
		const now = new Date('2026-11-30T00:00:00.000Z');
		const restriction = { userId: 'owner', revokedAt: null, endsAt: null };
		expect(canLift(restriction, 'owner', now)).toBe(true);
		expect(canLift(restriction, 'someone-else', now)).toBe(false);
		expect(canLift({ ...restriction, endsAt: now }, 'owner', now)).toBe(false);
		expect(canLift({ ...restriction, revokedAt: now }, 'owner', now)).toBe(false);
	});
});
