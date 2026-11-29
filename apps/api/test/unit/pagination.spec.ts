import { CURSOR_MAX } from '@karketplace/contracts';
import { describe, expect, it } from 'vitest';
import { AppError } from '../../src/common/errors/app-error.js';
import {
	decodeCursor,
	encodeCursor,
	keysetOrderBy,
	keysetWhere,
	mapPage,
	toPage,
	type SortKey
} from '../../src/common/persistence/pagination.js';

/* ---------- a tiny stand-in for the database: evaluates the Prisma shapes the helpers build */

type Row = { id: string; createdAt: Date; price: number | null };
type Where = Record<string, unknown>;
type OrderBy = ReturnType<typeof keysetOrderBy>;

const isDate = (value: unknown): value is Date => value instanceof Date;
const plain = (value: unknown) => (isDate(value) ? value.getTime() : value);

function matches(row: Row, where: Where): boolean {
	return Object.entries(where).every(([key, condition]) => {
		if (key === 'AND') return (condition as Where[]).every((part) => matches(row, part));
		if (key === 'OR') return (condition as Where[]).some((part) => matches(row, part));
		const value = plain(row[key as keyof Row]);
		if (condition === null) return value === null;
		if (typeof condition === 'object' && !isDate(condition)) {
			const { gt, lt } = condition as { gt?: unknown; lt?: unknown };
			if (value === null) return false; // SQL: NULL > x is not true
			if (gt !== undefined) return (value as number) > (plain(gt) as number);
			return (value as number) < (plain(lt) as number);
		}
		return value === plain(condition);
	});
}

function sorted(rows: readonly Row[], orderBy: OrderBy): Row[] {
	return [...rows].sort((a, b) => {
		for (const entry of orderBy) {
			const [field, spec] = Object.entries(entry)[0]!;
			const direction = typeof spec === 'string' ? spec : spec.sort;
			const x = plain(a[field as keyof Row]) as number | string | null;
			const y = plain(b[field as keyof Row]) as number | string | null;
			if (x === y) continue;
			if (x === null) return 1; // only `nulls: 'last'` keys hold nulls here
			if (y === null) return -1;
			return (x < y ? -1 : 1) * (direction === 'asc' ? 1 : -1);
		}
		return 0;
	});
}

function findMany(rows: readonly Row[], args: { where: Where; orderBy: OrderBy; take: number }) {
	return sorted(
		rows.filter((row) => matches(row, args.where)),
		args.orderBy
	).slice(0, args.take);
}

/** Follow `nextCursor` from the first page to the last, as a client would. */
function walk(rows: readonly Row[], order: readonly SortKey[], limit: number, scope?: string) {
	const pages: string[][] = [];
	let cursor: string | undefined;
	do {
		const after = decodeCursor(cursor, order, scope);
		const fetched = findMany(rows, {
			where: keysetWhere(order, after) as Where,
			orderBy: keysetOrderBy(order),
			take: limit + 1
		});
		const page = toPage(fetched, limit, order, scope);
		pages.push(page.items.map((row) => row.id));
		cursor = page.nextCursor ?? undefined;
	} while (cursor);
	return pages;
}

const at = (time: string) => new Date(`2026-11-13T${time}:00.000Z`);

/** Several rows share a timestamp and several share a price, and two have no price. */
const ROWS: Row[] = [
	{ id: 'a', createdAt: at('09:00'), price: 5000 },
	{ id: 'b', createdAt: at('10:00'), price: null },
	{ id: 'c', createdAt: at('10:00'), price: 3000 },
	{ id: 'd', createdAt: at('08:00'), price: 3000 },
	{ id: 'e', createdAt: at('10:00'), price: 0 },
	{ id: 'f', createdAt: at('09:00'), price: null },
	{ id: 'g', createdAt: at('07:00'), price: 3000 }
];

const NEWEST = [
	{ field: 'createdAt', direction: 'desc', type: 'date' },
	{ field: 'id', direction: 'asc' }
] as const satisfies SortKey[];

const PRICE_ASC = [
	{ field: 'price', direction: 'asc', type: 'number', nulls: 'last' },
	{ field: 'createdAt', direction: 'desc', type: 'date' },
	{ field: 'id', direction: 'asc' }
] as const satisfies SortKey[];

const PRICE_DESC = [
	{ field: 'price', direction: 'desc', type: 'number', nulls: 'last' },
	{ field: 'createdAt', direction: 'desc', type: 'date' },
	{ field: 'id', direction: 'asc' }
] as const satisfies SortKey[];

function rejection(run: () => unknown): AppError {
	try {
		run();
	} catch (error) {
		return error as AppError;
	}
	throw new Error('expected the cursor to be rejected');
}

describe('NFR-PERF-01: lists are read page by page with a cursor', () => {
	it.each([1, 2, 3, 6, 7, 20])('newest first: every row exactly once (page size %i)', (limit) => {
		expect(walk(ROWS, NEWEST, limit).flat()).toEqual(['b', 'c', 'e', 'a', 'f', 'd', 'g']);
	});

	it('cuts the pages at the page size', () => {
		expect(walk(ROWS, NEWEST, 3)).toEqual([['b', 'c', 'e'], ['a', 'f', 'd'], ['g']]);
	});

	it('answers an empty list with one empty page and no cursor', () => {
		expect(toPage([], 20, NEWEST)).toEqual({ items: [], nextCursor: null });
	});

	it('offers a next page only when the repository found one row more than the page size', () => {
		const rows = ROWS.slice(0, 3);

		expect(toPage(rows, 3, NEWEST).nextCursor).toBeNull();
		expect(toPage(rows, 4, NEWEST).nextCursor).toBeNull();

		const page = toPage(rows, 2, NEWEST);
		expect(page.items.map((row) => row.id)).toEqual(['a', 'b']);
		expect(decodeCursor(page.nextCursor!, NEWEST)).toEqual([at('10:00'), 'b']);
	});

	it('pages one row at a time at the smallest page size', () => {
		const page = toPage(ROWS.slice(0, 2), 1, NEWEST);

		expect(page.items.map((row) => row.id)).toEqual(['a']);
		expect(decodeCursor(page.nextCursor!, NEWEST)).toEqual([at('09:00'), 'a']);
		expect(toPage(ROWS.slice(0, 1), 1, NEWEST).nextCursor).toBeNull();
	});

	it('cuts at the largest page size the contract allows', () => {
		const many: Row[] = Array.from({ length: 101 }, (_, n) => ({
			id: `row-${String(n + 1).padStart(3, '0')}`,
			createdAt: at('09:00'),
			price: n
		}));

		const page = toPage(many, 100, NEWEST);

		expect(page.items).toHaveLength(100);
		expect(page.items.at(-1)!.id).toBe('row-100');
		expect(decodeCursor(page.nextCursor!, NEWEST)).toEqual([at('09:00'), 'row-100']);
		expect(toPage(many.slice(0, 100), 100, NEWEST)).toEqual({
			items: many.slice(0, 100),
			nextCursor: null
		});
	});

	// The route query is already checked against 1-100; any other value is a bug in the caller.
	it.each([0, -1, 101, 2.5, Number.NaN])('refuses page size %s as a programming error', (limit) => {
		const run = () => toPage(ROWS, limit, NEWEST);

		expect(run).toThrow(RangeError);
		expect(run).toThrow('The page size must be an integer from 1 to 100');
	});

	it('keeps the cursor when the items are mapped to views', () => {
		const page = toPage(ROWS.slice(0, 3), 2, NEWEST);

		expect(mapPage(page, (row) => row.id.toUpperCase())).toEqual({
			items: ['A', 'B'],
			nextCursor: page.nextCursor
		});
	});

	it('writes cursors short enough for the contract to accept back', () => {
		const longest = toPage(
			[
				{ id: '0b9c3c1e-8a7e-4d5f-9a62-3f1f6f0b2c11', createdAt: at('09:00'), price: 9_999_999 },
				{ id: 'ffffffff-ffff-4fff-bfff-ffffffffffff', createdAt: at('08:00'), price: 1 }
			],
			1,
			PRICE_DESC,
			'priceDesc'
		);

		expect(longest.nextCursor!.length).toBeLessThanOrEqual(CURSOR_MAX);
	});
});

describe('NFR-PERF-01: the id ends every sort key so the order is stable', () => {
	it('orders by the keys in turn', () => {
		expect(keysetOrderBy(NEWEST)).toEqual([{ createdAt: 'desc' }, { id: 'asc' }]);
	});

	it('starts the first page without a condition', () => {
		expect(keysetWhere(NEWEST, null)).toEqual({});
	});

	it('continues strictly after the last row, breaking ties on the next key', () => {
		expect(keysetWhere(NEWEST, [at('10:00'), 'c'])).toEqual({
			OR: [
				{ AND: [{ createdAt: { lt: at('10:00') } }] },
				{ AND: [{ createdAt: at('10:00') }, { id: { gt: 'c' } }] }
			]
		});
	});

	it('round-trips the key values of the last row through the cursor', () => {
		const cursor = encodeCursor([3000, at('10:00'), 'c']);

		expect(decodeCursor(cursor, PRICE_ASC)).toEqual([3000, at('10:00'), 'c']);
	});
});

describe('FR-DISC-04: sorting by price keeps listings without a price at the end', () => {
	it('orders nullable keys with nulls last in either direction', () => {
		expect(keysetOrderBy(PRICE_ASC)[0]).toEqual({ price: { sort: 'asc', nulls: 'last' } });
		expect(keysetOrderBy(PRICE_DESC)[0]).toEqual({ price: { sort: 'desc', nulls: 'last' } });
	});

	it.each([1, 2, 3, 7])('price ascending: every row exactly once (page size %i)', (limit) => {
		expect(walk(ROWS, PRICE_ASC, limit, 'priceAsc').flat()).toEqual([
			'e',
			'c',
			'd',
			'g',
			'a',
			'b',
			'f'
		]);
	});

	it.each([1, 2, 3, 7])('price descending: every row exactly once (page size %i)', (limit) => {
		expect(walk(ROWS, PRICE_DESC, limit, 'priceDesc').flat()).toEqual([
			'a',
			'c',
			'd',
			'g',
			'e',
			'b',
			'f'
		]);
	});

	it('refuses a cursor written for another sort', () => {
		const cursor = toPage(ROWS, 1, PRICE_ASC, 'priceAsc').nextCursor!;

		expect(rejection(() => decodeCursor(cursor, PRICE_DESC, 'priceDesc')).code).toBe('VALIDATION');
	});
});

describe('NFR-QUAL-03: a malformed page link is a VALIDATION error', () => {
	const base64 = (text: string) => Buffer.from(text).toString('base64url');

	it.each([
		['not base64 JSON', '%%%not-a-cursor%%%'],
		['JSON but not a list', base64('{"createdAt":"2026-11-13T10:00:00.000Z"}')],
		['too few values', encodeCursor([at('10:00')])],
		['too many values', encodeCursor([at('10:00'), 'c', 'x'])],
		['a date that is not a date', encodeCursor(['yesterday', 'c'])],
		['a number where a date belongs', encodeCursor([1_700_000_000_000, 'c'])],
		['a number where the id belongs', encodeCursor([at('10:00'), 42])],
		['null on a key that cannot be null', encodeCursor([null, 'c'])]
	])('%s', (_case, cursor) => {
		const error = rejection(() => decodeCursor(cursor, NEWEST));

		expect(error).toBeInstanceOf(AppError);
		expect(error.code).toBe('VALIDATION');
		expect(error.message).toBe('This page link is not valid.');
	});

	it('refuses a price that is not a finite number', () => {
		expect(
			rejection(() => decodeCursor(encodeCursor(['12', at('10:00'), 'c']), PRICE_ASC)).code
		).toBe('VALIDATION');
	});

	it('refuses a cursor without the sort it was written for', () => {
		const unscoped = toPage(ROWS, 1, PRICE_ASC).nextCursor!;

		expect(rejection(() => decodeCursor(unscoped, PRICE_ASC, 'priceAsc')).code).toBe('VALIDATION');
	});

	it('treats a missing or empty cursor as the first page', () => {
		expect(decodeCursor(undefined, NEWEST)).toBeNull();
		expect(decodeCursor('', NEWEST)).toBeNull();
	});

	// Model ids are PostgreSQL `uuid` columns: a well-formed cursor with a bad id must stop here,
	// before `keysetWhere` hands the id to the database.
	describe('ids of uuid columns', () => {
		const BY_ID = [
			{ field: 'createdAt', direction: 'desc', type: 'date' },
			{ field: 'id', direction: 'asc', type: 'uuid' }
		] as const satisfies SortKey[];
		const ID = '0b9c3c1e-8a7e-4d5f-9a62-3f1f6f0b2c11';

		it('accepts the ids the database writes', () => {
			const page = toPage([{ id: ID, createdAt: at('10:00'), price: null }, ROWS[0]!], 1, BY_ID);

			expect(decodeCursor(page.nextCursor!, BY_ID)).toEqual([at('10:00'), ID]);
		});

		it.each([
			['not a UUID', 'c'],
			['one character short', ID.slice(0, -1)],
			['a character that is not hexadecimal', `${ID.slice(0, -1)}g`],
			['surrounded by spaces', ` ${ID} `],
			['empty', ''],
			['a number', 42]
		])('refuses an id that is %s', (_case, id) => {
			const error = rejection(() => decodeCursor(encodeCursor([at('10:00'), id]), BY_ID));

			expect(error).toBeInstanceOf(AppError);
			expect(error.code).toBe('VALIDATION');
			expect(error.message).toBe('This page link is not valid.');
		});
	});
});
