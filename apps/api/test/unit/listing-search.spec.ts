/**
 * Browsing and searching listings (`ListingsService.search` → `PrismaListingRepository`) over the
 * memory database: which listings come back, in which order, page by page.
 */
import { randomUUID } from 'node:crypto';
import * as v from 'valibot';
import { ListingSearchQuerySchema, type Listing } from '@karketplace/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppError } from '../../src/common/errors/app-error.js';
import { encodeCursor } from '../../src/common/persistence/pagination.js';
import type { ListingRecord } from '../../src/modules/listings/listing.repository.js';
import { ListingsService } from '../../src/modules/listings/listings.service.js';
import { startListings, type Listings } from './support/listings.js';

let app: Listings;
let listings: ListingsService;
let ownerId: string;

/** Listing rows straight in the table, one minute apart (the first is the oldest). */
const SEED: Partial<ListingRecord>[] = [
	{ title: 'Calculus textbook', category: 'BOOKS', condition: 'USED', price: 15_000 },
	{ title: 'Desk lamp', category: 'ELECTRONICS', condition: 'LIKE_NEW', price: 8_000 },
	{ title: 'Free mini fridge', category: 'DORM_ESSENTIALS', exchangeType: 'GIVEAWAY', price: null },
	{ title: 'Pens 100% new', category: 'STATIONERY', condition: 'NEW', price: 2_000 },
	{
		title: 'Bookshelf',
		description: 'Holds a calculus set and more.',
		category: 'FURNITURE',
		price: 8_000,
		status: 'RESERVED'
	},
	{ title: 'Sold calculus notes', category: 'BOOKS', price: 3_000, status: 'COMPLETED' },
	{ title: 'Removed calculus answers', category: 'BOOKS', price: 1_000, status: 'REMOVED' },
	{ title: 'Free hangers', category: 'DORM_ESSENTIALS', exchangeType: 'GIVEAWAY', price: null }
];

const start = Date.parse('2026-11-20T00:00:00.000Z');

beforeAll(async () => {
	app = await startListings();
	listings = app.get(ListingsService);
	ownerId = app.users.add({ email: 'kim@kaist.ac.kr', displayName: 'Kim Seller' }).id;
	SEED.forEach((fields, i) => {
		const exchangeType = fields.exchangeType ?? 'SALE';
		const listing = app.database.listing.insert({
			ownerId,
			description: 'Used on campus.',
			condition: 'USED',
			exchangeType,
			status: 'AVAILABLE',
			...fields,
			sortPrice: exchangeType === 'GIVEAWAY' ? 0 : (fields.price ?? 0),
			createdAt: new Date(start + i * 60_000)
		});
		app.database.insertUpload(ownerId, { listingId: listing.id, alt: listing.title, position: 0 });
	});
});

afterAll(async () => {
	await app.close();
});

/** The route's query as the API handler receives it. */
const query = (input: Record<string, unknown> = {}) => v.parse(ListingSearchQuerySchema, input);

async function titles(input: Record<string, unknown> = {}): Promise<string[]> {
	return (await listings.search(query(input))).items.map((listing) => listing.title);
}

describe('FR-DISC-01: students browse the available listings, newest first (BR-05)', () => {
	it('lists available and reserved listings, never completed or removed ones', async () => {
		expect(await titles()).toEqual([
			'Free hangers',
			'Bookshelf',
			'Pens 100% new',
			'Free mini fridge',
			'Desk lamp',
			'Calculus textbook'
		]);
	});
});

describe('FR-DISC-02: a keyword matches the title or the description', () => {
	it('matches either field, whatever the case', async () => {
		expect(await titles({ q: 'CALCULUS' })).toEqual(['Bookshelf', 'Calculus textbook']);
	});

	it('takes % and _ literally', async () => {
		expect(await titles({ q: '100%' })).toEqual(['Pens 100% new']);
		expect(await titles({ q: '%' })).toEqual(['Pens 100% new']);
		expect(await titles({ q: '_' })).toEqual([]);
	});
});

describe('FR-DISC-03: filters by category, condition, exchange type and price range', () => {
	it('matches category, condition and exchange type exactly', async () => {
		expect(await titles({ category: 'BOOKS' })).toEqual(['Calculus textbook']);
		expect(await titles({ condition: 'LIKE_NEW' })).toEqual(['Desk lamp']);
		expect(await titles({ exchangeType: 'GIVEAWAY' })).toEqual([
			'Free hangers',
			'Free mini fridge'
		]);
		expect(await titles({ category: 'DORM_ESSENTIALS', exchangeType: 'SALE' })).toEqual([]);
	});

	it('includes both ends of a price range and counts a giveaway as 0 won', async () => {
		expect(await titles({ minPrice: '8000', maxPrice: '15000' })).toEqual([
			'Bookshelf',
			'Desk lamp',
			'Calculus textbook'
		]);
		expect(await titles({ maxPrice: '0' })).toEqual(['Free hangers', 'Free mini fridge']);
		expect(await titles({ minPrice: '1', maxPrice: '2000' })).toEqual(['Pens 100% new']);
	});
});

describe('FR-DISC-04: results sort by newest or by price, ties in a stable order', () => {
	it('sorts by price both ways, giveaways at 0', async () => {
		const ascending = await titles({ sort: 'priceAsc' });
		expect(ascending.slice(0, 2).sort()).toEqual(['Free hangers', 'Free mini fridge']);
		expect(ascending.slice(2)).toEqual([
			'Pens 100% new',
			...(await tiedAt8000()),
			'Calculus textbook'
		]);

		const descending = await titles({ sort: 'priceDesc' });
		expect(descending.slice(0, 4)).toEqual([
			'Calculus textbook',
			...(await tiedAt8000()),
			'Pens 100% new'
		]);
	});

	it('breaks a tie by id, the same in both directions', async () => {
		const ascending = (await listings.search(query({ sort: 'priceAsc' }))).items;
		const descending = (await listings.search(query({ sort: 'priceDesc' }))).items;
		const tied = (items: Listing[]) => items.filter((l) => l.price === 8_000).map((l) => l.id);
		expect(tied(ascending)).toEqual([...tied(ascending)].sort());
		expect(tied(descending)).toEqual(tied(ascending));
	});
});

/** The two 8,000 won listings, in id order. */
async function tiedAt8000(): Promise<string[]> {
	return app.database.listing.rows
		.filter((row) => row.price === 8_000)
		.sort((a, b) => (a.id < b.id ? -1 : 1))
		.map((row) => row.title);
}

describe('FR-DISC-04: a long result comes page by page with a cursor', () => {
	async function walk(input: Record<string, unknown>): Promise<string[][]> {
		const pages: string[][] = [];
		let cursor: string | undefined;
		do {
			const page = await listings.search(
				query({ limit: '2', ...input, ...(cursor ? { cursor } : {}) })
			);
			pages.push(page.items.map((listing) => listing.title));
			cursor = page.nextCursor ?? undefined;
		} while (cursor && pages.length < 10);
		return pages;
	}

	it('returns every listing once, in order, for each sort', async () => {
		for (const sort of ['newest', 'priceAsc', 'priceDesc']) {
			const pages = await walk({ sort });
			expect(pages.map((page) => page.length)).toEqual([2, 2, 2]);
			expect(pages.flat()).toEqual(await titles({ sort }));
		}
	});

	it('pages a filtered search with its filters', async () => {
		expect(await walk({ q: 'free', limit: '1' })).toEqual([['Free hangers'], ['Free mini fridge']]);
	});

	it('refuses a cursor that is not one, or that another sort issued', async () => {
		const priced = await listings.search(query({ sort: 'priceAsc', limit: '2' }));
		const badCursors = [
			{ sort: 'newest', cursor: 'not-a-cursor' },
			{ sort: 'priceDesc', cursor: priced.nextCursor },
			{ sort: 'newest', cursor: priced.nextCursor },
			{ sort: 'newest', cursor: encodeCursor(['newest', new Date(start), 'not-a-uuid']) }
		];
		for (const input of badCursors) {
			const error = await listings.search(query(input)).catch((e: unknown) => e);
			expect(error).toBeInstanceOf(AppError);
			expect(error).toMatchObject({ code: 'VALIDATION', message: 'This page link is not valid.' });
		}
	});

	it('refuses a cursor holding a price or time no listing can have', async () => {
		const id = randomUUID();
		const crafted = [
			{ sort: 'priceAsc', cursor: encodeCursor(['priceAsc', 1.5, id]) },
			{ sort: 'priceDesc', cursor: encodeCursor(['priceDesc', 3e9, id]) },
			{ sort: 'newest', cursor: encodeCursor(['newest', '-010000-01-01T00:00:00.000Z', id]) }
		];
		for (const input of crafted) {
			const error = await listings.search(query(input)).catch((e: unknown) => e);
			expect(error, input.cursor).toBeInstanceOf(AppError);
			expect(error).toMatchObject({ code: 'VALIDATION', message: 'This page link is not valid.' });
		}
	});
});

describe('NFR-SEC-04: a listing shows its owner without their email address', () => {
	it('names the owner by id and display name only', async () => {
		const [first] = (await listings.search(query({ limit: '1' }))).items;

		expect(first!.owner).toEqual({ id: ownerId, displayName: 'Kim Seller' });
		expect(JSON.stringify(first)).not.toContain('kim@kaist.ac.kr');
	});
});

describe('FR-DISC-06: each result carries what a listing card shows', () => {
	it('has the title, first photo, condition, price or none, status and owner', async () => {
		const [hangers, shelf] = (await listings.search(query({ limit: '2' }))).items;

		expect(shelf).toMatchObject({
			title: 'Bookshelf',
			condition: 'USED',
			price: 8_000,
			status: 'RESERVED',
			owner: { id: ownerId, displayName: 'Kim Seller' },
			images: [{ url: expect.stringMatching(/^\/api\/v1\/images\/[0-9a-f-]{36}$/), position: 0 }]
		});
		expect(hangers).toMatchObject({ exchangeType: 'GIVEAWAY', price: null });
	});
});
