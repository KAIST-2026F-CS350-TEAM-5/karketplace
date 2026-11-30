import assert from 'node:assert/strict';
import test from 'node:test';
import * as v from 'valibot';
import {
	API_PREFIX,
	IMAGE_UPLOAD_FIELD,
	IMAGE_UPLOAD_PATH,
	LISTINGS_PATH,
	ListingSchema,
	ListingSearchQuerySchema,
	MAX_LISTING_IMAGES,
	MAX_PRICE_KRW,
	buildPath,
	externalCompletionPath,
	imagePath,
	listingPath,
	routeUrl,
	routes,
	toFieldErrors,
	validationErrorBody,
	type ListingInput,
	type ListingSearch
} from '../src/index.ts';

const photo = (id: string, alt = '') => ({ id, alt });

/** What the web listing editor sends for a sale. */
const sale: ListingInput = {
	title: 'Desk lamp',
	category: 'ELECTRONICS',
	description: 'Bright and adjustable.',
	condition: 'USED',
	exchangeType: 'SALE',
	price: 12_000,
	images: [photo('front', 'Front of the lamp'), photo('back')]
};

const listingErrors = (input: unknown) =>
	toFieldErrors(v.safeParse(ListingSchema, input).issues ?? []);

/* ---------- listing body ---------- */

test('FR-LIST-01: a listing body is taken as the editor sends it, trimmed', () => {
	assert.deepEqual(
		v.parse(ListingSchema, {
			...sale,
			title: '  Desk lamp ',
			description: ' Bright and adjustable. ',
			images: [photo(' front ', ' Front of the lamp ')],
			ownerId: 'someone-else',
			status: 'COMPLETED'
		}),
		{ ...sale, images: [photo('front', 'Front of the lamp')] }
	);
});

test('FR-LIST-08: a listing missing its fields answers each field’s own message', () => {
	assert.deepEqual(listingErrors({}), {
		title: 'Add a title.',
		category: 'Choose a category.',
		description: 'Describe the item.',
		condition: 'Choose a condition.',
		exchangeType: 'Choose Sale or Giveaway.',
		images: 'Add at least one photo.'
	});
	assert.deepEqual(listingErrors({ ...sale, title: '   ', description: '' }), {
		title: 'Add a title.',
		description: 'Describe the item.'
	});
});

test('FR-LIST-08: a title has at most 80 characters and a description at most 2000', () => {
	assert.equal(v.safeParse(ListingSchema, { ...sale, title: 't'.repeat(80) }).success, true);
	assert.deepEqual(listingErrors({ ...sale, title: 't'.repeat(81) }), {
		title: 'Keep the title under 80 characters.'
	});
	assert.equal(
		v.safeParse(ListingSchema, { ...sale, description: 'd'.repeat(2000) }).success,
		true
	);
	assert.deepEqual(listingErrors({ ...sale, description: 'd'.repeat(2001) }), {
		description: 'Keep the description under 2000 characters.'
	});
});

test('NFR-QUAL-03: text with a NUL character, which cannot be stored, is refused per field', () => {
	const unsaved = 'This text contains a character that cannot be saved.';
	assert.deepEqual(
		listingErrors({
			...sale,
			title: 'Desk\u0000lamp',
			description: 'Bright\u0000',
			images: [photo('front', 'Front\u0000')]
		}),
		{ title: unsaved, description: unsaved, images: unsaved }
	);
});

test('FR-LIST-10: category and condition come from the fixed lists', () => {
	assert.deepEqual(listingErrors({ ...sale, category: 'CARS', condition: 'BROKEN' }), {
		category: 'Choose a category.',
		condition: 'Choose a condition.'
	});
	assert.deepEqual(listingErrors({ ...sale, exchangeType: 'TRADE' }), {
		exchangeType: 'Choose Sale or Giveaway.'
	});
});

test('FR-LIST-04: a sale has a price of 1 to 10,000,000 whole won', () => {
	assert.equal(v.parse(ListingSchema, { ...sale, price: 1 }).price, 1);
	assert.equal(v.parse(ListingSchema, { ...sale, price: MAX_PRICE_KRW }).price, MAX_PRICE_KRW);
	for (const price of [null, undefined, 0, -100, 1.5, '12000'])
		assert.deepEqual(
			listingErrors({ ...sale, price }),
			{ price: 'Enter a price in won (whole number above 0).' },
			String(price)
		);
	assert.deepEqual(listingErrors({ ...sale, price: MAX_PRICE_KRW + 1 }), {
		price: 'That price is too high.'
	});
});

test('FR-LIST-03: a giveaway has no price, whatever is sent', () => {
	const giveaway = { ...sale, exchangeType: 'GIVEAWAY' };
	assert.equal(v.parse(ListingSchema, { ...giveaway, price: null }).price, null);
	assert.equal(v.parse(ListingSchema, { ...giveaway, price: 5_000 }).price, null);
	const { price: _price, ...withoutPrice } = giveaway;
	assert.equal(v.parse(ListingSchema, withoutPrice).price, null);
});

test('FR-LIST-04/08: a missing sale price is reported with the other field problems', () => {
	assert.deepEqual(listingErrors({ ...sale, title: '', price: null }), {
		title: 'Add a title.',
		price: 'Enter a price in won (whole number above 0).'
	});
});

test('FR-LIST-09: a listing has one to seven photos, each used once', () => {
	const photos = (count: number) => Array.from({ length: count }, (_, i) => photo(`photo-${i}`));
	assert.equal(
		v.parse(ListingSchema, { ...sale, images: photos(MAX_LISTING_IMAGES) }).images.length,
		7
	);
	assert.deepEqual(listingErrors({ ...sale, images: [] }), { images: 'Add at least one photo.' });
	assert.deepEqual(listingErrors({ ...sale, images: photos(MAX_LISTING_IMAGES + 1) }), {
		images: 'Use at most 7 photos.'
	});
	assert.deepEqual(listingErrors({ ...sale, images: [photo('same'), photo('same')] }), {
		images: 'Each photo can be used only once.'
	});
	// Ids are UUIDs, which name the same upload in either letter case.
	const id = '0b9c3c1e-8a7e-4d5f-9a62-3f1f6f0b2c11';
	assert.deepEqual(listingErrors({ ...sale, images: [photo(id), photo(id.toUpperCase())] }), {
		images: 'Each photo can be used only once.'
	});
	assert.deepEqual(listingErrors({ ...sale, images: 'front' }), {
		images: 'Add at least one photo.'
	});
});

test('FR-LIST-09: a photo reference names an upload and may describe it', () => {
	assert.deepEqual(v.parse(ListingSchema, { ...sale, images: [{ id: 'front' }] }).images, [
		photo('front', '')
	]);
	for (const image of [{}, { id: '' }, { id: '  ' }, { id: 7 }, { id: 'x'.repeat(101) }])
		assert.deepEqual(
			listingErrors({ ...sale, images: [image] }),
			{ images: 'One or more photos have not finished uploading.' },
			JSON.stringify(image)
		);
	assert.deepEqual(listingErrors({ ...sale, images: [photo('front', 'a'.repeat(201))] }), {
		images: 'Keep photo descriptions under 200 characters.'
	});
});

/* ---------- search query ---------- */

test('FR-DISC-01: a search without filters is the newest 20', () => {
	const query = v.parse(ListingSearchQuerySchema, {});
	assert.equal(query.limit, 20);
	assert.equal(query.sort, 'newest');
	for (const key of [
		'q',
		'category',
		'condition',
		'exchangeType',
		'minPrice',
		'maxPrice',
		'cursor'
	])
		assert.equal(query[key as keyof typeof query], undefined, key);
});

test('FR-DISC-02/03/04: the query string the web client sends is read with its types', () => {
	// `http-gateway.svelte.ts` sends every defined `ListingSearch` value through `String()`.
	const search: Required<ListingSearch> = {
		q: ' campus & lab ',
		category: 'BOOKS',
		condition: 'LIKE_NEW',
		exchangeType: 'SALE',
		minPrice: 10_000,
		maxPrice: 15_000,
		sort: 'priceAsc',
		cursor: 'opaque'
	};
	const sent = Object.fromEntries(Object.entries(search).map(([k, value]) => [k, String(value)]));
	assert.deepEqual(v.parse(ListingSearchQuerySchema, sent), {
		limit: 20,
		...search,
		q: 'campus & lab'
	});
});

test('FR-DISC-02: a blank keyword is no keyword; a long one is refused', () => {
	assert.equal(v.parse(ListingSearchQuerySchema, { q: '   ' }).q, undefined);
	assert.equal(v.safeParse(ListingSearchQuerySchema, { q: 'k'.repeat(100) }).success, true);
	assert.equal(
		v.safeParse(ListingSearchQuerySchema, { q: 'k'.repeat(101) }).issues?.[0]?.message,
		'Keep the search under 100 characters.'
	);
});

test('NFR-QUAL-03: a keyword with a NUL character is refused', () => {
	assert.equal(
		v.safeParse(ListingSearchQuerySchema, { q: 'desk\u0000lamp' }).issues?.[0]?.message,
		'The search words contain a character that cannot be searched.'
	);
});

test('FR-DISC-03/04: a filter or sort outside its values is refused with its own message', () => {
	const first = (query: Record<string, unknown>) =>
		v.safeParse(ListingSearchQuerySchema, query).issues?.[0]?.message;
	assert.equal(first({ category: 'CARS' }), 'Choose a valid category.');
	assert.equal(first({ condition: 'BROKEN' }), 'Choose a valid condition.');
	assert.equal(first({ exchangeType: 'TRADE' }), 'Choose Sale or Giveaway.');
	assert.equal(first({ sort: 'oldest' }), 'Choose a valid sort order.');
	for (const price of ['-1', '1.5', 'cheap', '', String(MAX_PRICE_KRW + 1)])
		assert.equal(first({ minPrice: price }), 'Enter a price in won (whole number).', price);
	assert.equal(v.parse(ListingSearchQuerySchema, { minPrice: '0', maxPrice: '0' }).maxPrice, 0);
});

test('BR-05: a search cannot ask for other statuses or another owner', () => {
	const query = v.parse(ListingSearchQuerySchema, { status: 'REMOVED', ownerId: 'someone' });
	assert.equal('status' in query, false);
	assert.equal('ownerId' in query, false);
});

test('NFR-QUAL-03: a bad search answers its first problem without field errors', () => {
	const result = v.safeParse(routes.searchListings.query, { sort: 'oldest', limit: '0' });
	assert.deepEqual(validationErrorBody(routes.searchListings, result.issues ?? []), {
		code: 'VALIDATION',
		message: 'Use a page size from 1 to 100.'
	});
});

test('FR-LIST-08: a listing that cannot be published answers a summary and field errors', () => {
	const result = v.safeParse(routes.createListing.body, { ...sale, title: '' });
	assert.deepEqual(validationErrorBody(routes.createListing, result.issues ?? []), {
		code: 'VALIDATION',
		message: 'Some details are missing or invalid. The listing was not published.',
		fieldErrors: { title: 'Add a title.' }
	});
});

/* ---------- the routes the web client calls ---------- */

test('FR-LIST-01/05/06: the listing routes are at the paths the web client builds', () => {
	const id = 'a b/c';
	assert.equal(routes.searchListings.path, LISTINGS_PATH);
	assert.equal(routes.createListing.path, LISTINGS_PATH);
	assert.equal(buildPath(routes.getListing, { id }), listingPath(id));
	assert.equal(buildPath(routes.updateListing, { id }), listingPath(id));
	assert.equal(buildPath(routes.removeListing, { id }), listingPath(id));
	assert.equal(buildPath(routes.completeListingExternally, { id }), externalCompletionPath(id));
	assert.deepEqual(
		[
			routes.searchListings.method,
			routes.getListing.method,
			routes.createListing.method,
			routes.updateListing.method,
			routes.removeListing.method,
			routes.completeListingExternally.method
		],
		['GET', 'GET', 'POST', 'PATCH', 'DELETE', 'POST']
	);
	assert.equal(routes.updateListing.ifMatch, true);
});

test('FR-LIST-09: a photo is uploaded in the field the web client fills and read at its URL', () => {
	assert.equal(routes.uploadImage.path, IMAGE_UPLOAD_PATH);
	assert.equal(routes.uploadImage.method, 'POST');
	assert.equal(routes.uploadImage.multipart, IMAGE_UPLOAD_FIELD);
	assert.equal(routeUrl(routes.getImage, { id: 'photo-1' }), API_PREFIX + imagePath('photo-1'));
	assert.equal(routes.getImage.response, 'binary');
});

test('NFR-SEC-03: every listing and photo route needs a signed-in student', () => {
	for (const name of [
		'searchListings',
		'getListing',
		'uploadImage',
		'getImage',
		'createListing',
		'updateListing',
		'removeListing',
		'completeListingExternally'
	] as const)
		assert.equal(routes[name].auth, 'user', name);
});
