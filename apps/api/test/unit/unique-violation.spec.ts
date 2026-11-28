import { describe, expect, it } from 'vitest';
import { isUniqueViolation } from '../../src/common/persistence/unique-violation.js';

describe('BR-04: a unique-index violation is recognised however the driver reports it', () => {
	it.each([
		[
			'a Prisma P2002 error',
			Object.assign(new Error('Unique constraint failed'), { code: 'P2002' })
		],
		['a raw Postgres 23505 error', { code: '23505', message: 'duplicate key value' }],
		['a driver adapter error', { originalCode: '23505', kind: 'UniqueConstraintViolation' }],
		[
			'an error that wraps one',
			new Error('Transaction failed', { cause: new Error('insert', { cause: { code: '23505' } }) })
		]
	])('%s', (_case, error) => {
		expect(isUniqueViolation(error)).toBe(true);
	});

	it.each([
		['another Prisma error', { code: 'P2025' }],
		['a foreign-key violation', { code: '23503' }],
		['a plain error', new Error('duplicate key value')],
		['nothing', undefined],
		['a string', 'P2002']
	])('not %s', (_case, error) => {
		expect(isUniqueViolation(error)).toBe(false);
	});

	it('gives up on a cause chain that loops', () => {
		const looping: { message: string; cause?: unknown } = { message: 'loop' };
		looping.cause = looping;

		expect(isUniqueViolation(looping)).toBe(false);
	});
});
