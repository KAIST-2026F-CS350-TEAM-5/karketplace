/**
 * The item request board (`RequestsService.list` → `PrismaItemRequestRepository.listActive`) over
 * the memory database: which requests come back, in which order, page by page.
 */
import { randomUUID } from 'node:crypto';
import * as v from 'valibot';
import {
	CATEGORIES,
	RequestListQuerySchema,
	serviceToday,
	utcMidnightOf
} from '@karketplace/contracts';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { AppError } from '../../src/common/errors/app-error.js';
import { encodeCursor } from '../../src/common/persistence/pagination.js';
import { RequestsService } from '../../src/modules/requests/requests.service.js';
import {
	dayFromToday,
	startRequests,
	type ItemRequestRow,
	type Requests
} from './support/requests.js';

let app: Requests;
let requests: RequestsService;
let requesterId: string;

/** The `DATE` column's value for the day `days` after today in Korea. */
const inDays = (days: number) => utcMidnightOf(dayFromToday(days));

/** Request rows straight in the table, one minute apart (the first is the oldest). */
const SEED: Partial<ItemRequestRow>[] = [
	{
		title: 'Calculus textbook',
		description: 'For the linear algebra course.',
		category: 'BOOKS',
		desiredCondition: 'USED',
		maxPrice: 15_000,
		deadline: inDays(10)
	},
	{
		title: 'Desk lamp',
		category: 'ELECTRONICS',
		desiredCondition: 'LIKE_NEW',
		maxPrice: 8_000,
		deadline: inDays(3)
	},
	{ title: 'Any chair', category: 'FURNITURE' },
	{
		title: null,
		description: 'Pens 100% new, any brand',
		category: 'STATIONERY',
		desiredCondition: 'NEW',
		maxPrice: 2_000,
		deadline: inDays(3)
	},
	{ title: 'Mini fridge', category: 'DORM_ESSENTIALS', desiredCondition: 'USED', maxPrice: 8_000 },
	{ title: 'Fulfilled calculus notes', category: 'BOOKS', status: 'FULFILLED' },
	{ title: 'Canceled calculus answers', category: 'BOOKS', status: 'CANCELED' },
	{ title: 'Removed calculus set', category: 'BOOKS', status: 'REMOVED' },
	{ title: 'Overdue calculus guide', category: 'BOOKS', deadline: inDays(-1) },
	{ title: 'Bike lock', maxPrice: 0, deadline: inDays(0) }
];

const start = Date.parse('2026-11-20T00:00:00.000Z');

beforeAll(async () => {
	app = await startRequests();
	requests = app.get(RequestsService);
	requesterId = app.users.add({ email: 'kim@kaist.ac.kr', displayName: 'Kim Requester' }).id;
	SEED.forEach((fields, i) => {
		app.database.itemRequest.insert({
			requesterId,
			description: 'Wanted on campus.',
			...fields,
			createdAt: new Date(start + i * 60_000)
		});
	});
});

afterAll(async () => {
	await app.close();
});

/** The route's query as the API handler receives it. */
const query = (input: Record<string, unknown> = {}) => v.parse(RequestListQuerySchema, input);

/** The title, or the description of a request without one. */
async function names(input: Record<string, unknown> = {}): Promise<string[]> {
	return (await requests.list(query(input))).items.map((r) => r.title ?? r.description);
}

const ACTIVE_NEWEST = [
	'Bike lock',
	'Mini fridge',
	'Pens 100% new, any brand',
	'Any chair',
	'Desk lamp',
	'Calculus textbook'
];

describe('FR-REQ-03: students see the active requests, newest first (FR-REQ-06)', () => {
	it('lists active requests only, never fulfilled, canceled or removed ones', async () => {
		expect(await names()).toEqual(ACTIVE_NEWEST);
	});

	it('leaves out a request whose deadline day has passed, though its row still says ACTIVE', async () => {
		const page = await requests.list(query());
		expect(page.items.every((r) => r.status === 'ACTIVE' && r.closeReason === null)).toBe(true);
		expect(await names({ q: 'overdue' })).toEqual([]);
		expect(await names({ q: 'bike' })).toEqual(['Bike lock']);
	});

	it('judges a page at one moment, even when midnight in Korea passes during the read', async () => {
		const due = app.database.itemRequest.insert({
			requesterId,
			title: 'Umbrella by midnight',
			description: 'Wanted on campus.',
			deadline: utcMidnightOf('2026-11-20')
		});
		const table = app.database.itemRequest;
		const findMany = table.findMany.bind(table);
		vi.useFakeTimers({ toFake: ['Date'] });
		// 23:59:59.999 on 20 November in Korea; the query ends at midnight, on 21 November.
		vi.setSystemTime(new Date('2026-11-20T14:59:59.999Z'));
		vi.spyOn(table, 'findMany').mockImplementationOnce(async (args) => {
			const rows = await findMany(args);
			vi.setSystemTime(new Date('2026-11-20T15:00:00.000Z'));
			return rows;
		});
		try {
			const page = await requests.list(query({ q: 'umbrella by midnight' }));

			expect(page.items).toMatchObject([{ id: due.id, status: 'ACTIVE', closeReason: null }]);
		} finally {
			vi.useRealTimers();
			vi.restoreAllMocks();
			table.rows = table.rows.filter((row) => row.id !== due.id);
		}
	});

	it('answers what a request card shows', async () => {
		const [bike] = (await requests.list(query({ limit: '1' }))).items;
		expect(bike).toMatchObject({
			requester: { id: requesterId, displayName: 'Kim Requester' },
			title: 'Bike lock',
			category: null,
			maxPrice: 0,
			desiredCondition: null,
			deadline: serviceToday(),
			status: 'ACTIVE'
		});
	});
});

describe('FR-REQ-09: a keyword matches the title or the description', () => {
	it('matches either field, whatever the case', async () => {
		expect(await names({ q: 'LAMP' })).toEqual(['Desk lamp']);
		expect(await names({ q: 'Linear Algebra' })).toEqual(['Calculus textbook']);
		expect(await names({ q: 'any' })).toEqual(['Pens 100% new, any brand', 'Any chair']);
	});

	it('takes % and _ literally', async () => {
		expect(await names({ q: '100%' })).toEqual(['Pens 100% new, any brand']);
		expect(await names({ q: '%' })).toEqual(['Pens 100% new, any brand']);
		expect(await names({ q: '_' })).toEqual([]);
	});
});

describe('FR-REQ-09: filters by category and desired condition', () => {
	it('matches each exactly, and both together', async () => {
		expect(await names({ category: 'BOOKS' })).toEqual(['Calculus textbook']);
		expect(await names({ desiredCondition: 'USED' })).toEqual(['Mini fridge', 'Calculus textbook']);
		expect(await names({ category: 'DORM_ESSENTIALS', desiredCondition: 'USED' })).toEqual([
			'Mini fridge'
		]);
		expect(await names({ category: 'FURNITURE', desiredCondition: 'USED' })).toEqual([]);
	});

	it('never matches a request without that field to a value of the filter', async () => {
		for (const category of CATEGORIES)
			expect(await names({ category }), category).not.toContain('Bike lock');
		expect(await names({ desiredCondition: 'NEW' })).toEqual(['Pens 100% new, any brand']);
	});
});

describe('FR-REQ-09: the board sorts by deadline or by budget, ties in a stable order', () => {
	it('puts the soonest deadline first and requests without one last', async () => {
		expect(await names({ sort: 'deadline' })).toEqual([
			'Bike lock',
			'Pens 100% new, any brand',
			'Desk lamp',
			'Calculus textbook',
			'Mini fridge',
			'Any chair'
		]);
	});

	it('puts the highest budget first and requests without one last', async () => {
		expect(await names({ sort: 'budgetDesc' })).toEqual([
			'Calculus textbook',
			'Mini fridge',
			'Desk lamp',
			'Pens 100% new, any brand',
			'Bike lock',
			'Any chair'
		]);
	});
});

describe('FR-REQ-09: a long board comes page by page with a cursor', () => {
	async function walk(input: Record<string, unknown>): Promise<string[][]> {
		const pages: string[][] = [];
		let cursor: string | undefined;
		do {
			const page = await requests.list(
				query({ limit: '2', ...input, ...(cursor ? { cursor } : {}) })
			);
			pages.push(page.items.map((r) => r.title ?? r.description));
			cursor = page.nextCursor ?? undefined;
		} while (cursor && pages.length < 10);
		return pages;
	}

	it('returns every request once, in order, for each sort', async () => {
		for (const sort of ['newest', 'deadline', 'budgetDesc']) {
			const pages = await walk({ sort });
			expect(
				pages.map((page) => page.length),
				sort
			).toEqual([2, 2, 2]);
			expect(pages.flat(), sort).toEqual(await names({ sort }));
		}
	});

	it('pages a filtered board with its filters', async () => {
		expect(await walk({ desiredCondition: 'USED', limit: '1' })).toEqual([
			['Mini fridge'],
			['Calculus textbook']
		]);
	});

	it('refuses a cursor that is not one, that another sort issued, or that holds no id', async () => {
		const byBudget = await requests.list(query({ sort: 'budgetDesc', limit: '2' }));
		const byDeadline = await requests.list(query({ sort: 'deadline', limit: '2' }));
		const badCursors = [
			{ sort: 'newest', cursor: 'not-a-cursor' },
			{ sort: 'deadline', cursor: byBudget.nextCursor },
			{ sort: 'budgetDesc', cursor: byDeadline.nextCursor },
			{ sort: 'newest', cursor: byBudget.nextCursor },
			{ sort: 'newest', cursor: encodeCursor(['newest', new Date(start), 'not-a-uuid']) },
			{ sort: 'deadline', cursor: encodeCursor(['deadline', 'soon', new Date(start), null]) }
		];
		for (const input of badCursors) {
			const error = await requests.list(query(input)).catch((e: unknown) => e);
			expect(error, JSON.stringify(input)).toBeInstanceOf(AppError);
			expect(error).toMatchObject({ code: 'VALIDATION', message: 'This page link is not valid.' });
		}
	});

	it('refuses a cursor holding a budget or a time its column cannot store', async () => {
		const id = randomUUID();
		const at = new Date(start).toISOString();
		// A fractional and an out-of-range budget; times out of range or not written as stored.
		const crafted = [
			{ sort: 'budgetDesc', cursor: encodeCursor(['budgetDesc', 1.5, at, id]) },
			{ sort: 'budgetDesc', cursor: encodeCursor(['budgetDesc', 3e9, at, id]) },
			{
				sort: 'deadline',
				cursor: encodeCursor(['deadline', '+275760-09-13T00:00:00.000Z', at, id])
			},
			{ sort: 'deadline', cursor: encodeCursor(['deadline', '2026-12-05', at, id]) },
			{ sort: 'newest', cursor: encodeCursor(['newest', '-010000-01-01T00:00:00.000Z', id]) }
		];
		for (const input of crafted) {
			const error = await requests.list(query(input)).catch((e: unknown) => e);
			expect(error, input.cursor).toBeInstanceOf(AppError);
			expect(error).toMatchObject({ code: 'VALIDATION', message: 'This page link is not valid.' });
		}
	});
});
