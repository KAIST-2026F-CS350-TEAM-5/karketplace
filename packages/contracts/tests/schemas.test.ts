import assert from 'node:assert/strict';
import test from 'node:test';
import * as v from 'valibot';
import {
	CURSOR_MAX,
	PAGE_LIMIT_DEFAULT,
	PAGE_LIMIT_MAX,
	PageQuerySchema,
	deadlineEndsAt,
	serviceToday,
	toFieldErrors
} from '../src/index.ts';

test('a list query defaults to 20 items and accepts a query-string number', () => {
	assert.deepEqual(v.parse(PageQuerySchema, {}), { limit: PAGE_LIMIT_DEFAULT });
	assert.deepEqual(v.parse(PageQuerySchema, { limit: ' 50 ', cursor: 'abc' }), {
		limit: 50,
		cursor: 'abc'
	});
	assert.equal(v.parse(PageQuerySchema, { limit: PAGE_LIMIT_MAX }).limit, 100);
});

test('a list query refuses a page size outside 1 to 100', () => {
	for (const limit of [0, 101, 1.5, '-1', 'ten', '', null])
		assert.equal(v.safeParse(PageQuerySchema, { limit }).success, false, String(limit));
});

test('a list query refuses an empty or oversized cursor', () => {
	assert.equal(v.safeParse(PageQuerySchema, { cursor: '' }).success, false);
	assert.equal(v.safeParse(PageQuerySchema, { cursor: 'c'.repeat(CURSOR_MAX) }).success, true);
	assert.equal(v.safeParse(PageQuerySchema, { cursor: 'c'.repeat(CURSOR_MAX + 1) }).success, false);
});

test('unknown query keys are dropped', () => {
	assert.deepEqual(v.parse(PageQuerySchema, { limit: 5, ownerId: 'someone-else' }), { limit: 5 });
});

test('NFR-QUAL-03: schema issues become one message per top-level field', () => {
	const result = v.safeParse(PageQuerySchema, { limit: 0, cursor: '' });
	assert.equal(result.success, false);
	assert.deepEqual(toFieldErrors(result.issues ?? []), {
		limit: 'Use a page size from 1 to 100.',
		cursor: 'This page link is not valid.'
	});
});

test('field errors keep the first message, follow aliases and skip issues without a field', () => {
	assert.deepEqual(
		toFieldErrors(
			[
				{ message: 'first', path: [{ key: 'price' }] },
				{ message: 'second', path: [{ key: 'price' }] },
				{ message: 'nested', path: ['images', 0, 'alt'] },
				{ message: 'index', path: [3] },
				{ message: 'whole body' },
				{ message: 'symbol key', path: [{ key: Symbol('x') }] }
			],
			{ images: 'photos' }
		),
		{ price: 'first', photos: 'nested', '3': 'index' }
	);
});

test('the service day and a deadline end follow Korea time', () => {
	assert.equal(serviceToday(new Date('2026-11-20T14:59:59Z')), '2026-11-20');
	assert.equal(serviceToday(new Date('2026-11-20T15:00:00Z')), '2026-11-21');
	assert.equal(deadlineEndsAt('2026-11-20').toISOString(), '2026-11-20T14:59:59.999Z');
});
