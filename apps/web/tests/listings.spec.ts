import { expect, test, type BrowserContext } from '@playwright/test';
import {
	API_PREFIX,
	AUTH_PATHS,
	LISTINGS_PATH,
	SESSION_COOKIE,
	imagePath,
	listingPath,
	type CurrentUser,
	type Listing
} from '@karketplace/contracts';

const student: CurrentUser = {
	id: 'listing-reader',
	displayName: 'Listing Reader',
	email: 'reader@kaist.ac.kr',
	role: 'STUDENT',
	verifiedAt: '2026-11-18T00:00:00Z',
	joinedAt: '2026-11-17T00:00:00Z',
	restrictions: []
};
const book: Listing = {
	id: 'lab-book',
	owner: { id: 'book-seller', displayName: 'Book Seller' },
	title: 'Campus lab handbook',
	category: 'BOOKS',
	description: 'For campus & lab work. Notes on the second page.',
	condition: 'LIKE_NEW',
	exchangeType: 'SALE',
	price: 12000,
	status: 'AVAILABLE',
	images: [
		{
			id: 'front-cover',
			alt: 'Front cover of the handbook',
			position: 0,
			url: API_PREFIX + imagePath('front-cover')
		},
		{
			id: 'back-cover',
			alt: 'Back cover of the handbook',
			position: 1,
			url: API_PREFIX + imagePath('back-cover')
		}
	],
	createdAt: '2026-11-17T12:00:00Z',
	updatedAt: '2026-11-18T10:00:00Z',
	version: 1,
	completedExternally: false
};
const lamp: Listing = {
	...book,
	id: 'study-lamp',
	title: 'Study lamp',
	category: 'ELECTRONICS',
	description: 'Adjustable light for a small desk.',
	condition: 'USED',
	price: 8000,
	images: []
};
const keyboard: Listing = {
	...lamp,
	id: 'pocket-keyboard',
	title: 'Pocket keyboard',
	description: 'Works with a tablet.',
	exchangeType: 'GIVEAWAY',
	price: null,
	status: 'RESERVED'
};
const inventory = [book, lamp, keyboard];
const cursor = 'page-2_opaque';
const cookie = 'listing-fixture';
const photo = Buffer.from(
	'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLttAAAAABJRU5ErkJggg==',
	'base64'
);

async function mockListings(context: BrowserContext, baseURL: string | undefined, signedIn = true) {
	if (!baseURL) throw new Error('The browser test needs its configured baseURL.');
	if (signedIn) {
		await context.addCookies([
			{ name: SESSION_COOKIE, value: cookie, url: baseURL, httpOnly: true }
		]);
	}
	const api = {
		searches: [] as URLSearchParams[],
		details: [] as string[],
		failList: false,
		failDetail: false
	};
	await context.route('**' + API_PREFIX + '/**', async (route) => {
		const request = route.request();
		const url = new URL(request.url());
		const path = url.pathname.slice(API_PREFIX.length);
		if (path === AUTH_PATHS.login && request.method() === 'POST') {
			return route.fulfill({
				json: { data: student },
				headers: {
					'Set-Cookie': SESSION_COOKIE + '=' + cookie + '; Path=/; HttpOnly; SameSite=Lax'
				}
			});
		}

		if (path === LISTINGS_PATH) api.searches.push(url.searchParams);
		const hasCookie = (await request.headerValue('cookie'))?.includes(
			SESSION_COOKIE + '=' + cookie
		);
		if (!hasCookie) {
			return route.fulfill({
				status: 401,
				json: { error: { code: 'UNAUTHENTICATED', message: 'Sign in to continue.' } }
			});
		}
		if (path === AUTH_PATHS.getMe) return route.fulfill({ json: { data: student } });
		if (path === LISTINGS_PATH) {
			const params = url.searchParams;
			if (api.failList) return route.fulfill({ status: 503 });
			const matches = inventory.filter((item) => {
				const keyword = params.get('q')?.toLowerCase();
				const price = item.price ?? 0;
				return (
					(!keyword || (item.title + ' ' + item.description).toLowerCase().includes(keyword)) &&
					(!params.has('category') || item.category === params.get('category')) &&
					(!params.has('condition') || item.condition === params.get('condition')) &&
					(!params.has('exchangeType') || item.exchangeType === params.get('exchangeType')) &&
					(!params.has('minPrice') || price >= Number(params.get('minPrice'))) &&
					(!params.has('maxPrice') || price <= Number(params.get('maxPrice')))
				);
			});
			if (params.get('sort') === 'priceAsc')
				matches.sort((a, b) => (a.price ?? 0) - (b.price ?? 0));
			if (params.get('sort') === 'priceDesc')
				matches.sort((a, b) => (b.price ?? 0) - (a.price ?? 0));
			const start = params.get('cursor') === cursor ? 2 : 0;
			return route.fulfill({
				json: {
					data: matches.slice(start, start + 2),
					page: { nextCursor: start + 2 < matches.length ? cursor : null }
				}
			});
		}
		if (path.startsWith(LISTINGS_PATH + '/')) {
			api.details.push(path);
			if (api.failDetail) return route.fulfill({ status: 503 });
			const item = inventory.find((entry) => listingPath(entry.id) === path);
			if (item) return route.fulfill({ json: { data: item } });
			return route.fulfill({
				status: 404,
				json: {
					error: {
						code: 'NOT_FOUND',
						message: 'This listing was removed and is no longer available.'
					}
				}
			});
		}
		if (book.images.some((image) => imagePath(image.id) === path)) {
			return route.fulfill({ contentType: 'image/png', body: photo });
		}
		return route.fulfill({ status: 404 });
	});
	return api;
}

test('FR-DISC-01: guests sign in before a filtered listing read and return to their search', async ({
	page,
	context,
	baseURL
}) => {
	const api = await mockListings(context, baseURL, false);
	await page.goto('/listings?category=BOOKS');
	await expect(page.getByRole('heading', { name: 'Sign in', exact: true })).toBeVisible();
	expect(new URL(page.url()).searchParams.get('next')).toBe('/listings?category=BOOKS');
	expect(api.searches).toHaveLength(0);
	await page.getByLabel('KAIST email').fill(student.email);
	await page.getByLabel('Password', { exact: true }).fill('Fixture-password');
	await page.getByRole('button', { name: 'Sign in', exact: true }).click();
	await expect(page.getByRole('link', { name: book.title })).toBeVisible();
	await expect(page).toHaveURL(/\/listings\?category=BOOKS$/);
	expect(api.searches.at(-1)?.get('category')).toBe('BOOKS');
});

test('FR-DISC-01/05: cursor navigation preserves the results page and shows reserved and free items', async ({
	page,
	context,
	baseURL
}) => {
	const api = await mockListings(context, baseURL);
	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto('/account');
	await page
		.getByRole('navigation', { name: 'Quick' })
		.getByRole('link', { name: 'Listings' })
		.click();
	await expect(page.getByRole('link', { name: book.title })).toBeVisible();
	await page.getByRole('link', { name: 'Next page' }).click();
	await expect(page.getByRole('link', { name: keyboard.title })).toBeVisible();
	await expect(page.getByRole('link', { name: book.title })).toHaveCount(0);
	expect(api.searches.at(-1)?.get('cursor')).toBe(cursor);
	await expect(page.getByText('Free', { exact: true })).toBeVisible();
	await expect(page.getByText('Reserved', { exact: true })).toBeVisible();

	await page.getByRole('link', { name: keyboard.title }).click();
	await expect(page.getByRole('heading', { name: keyboard.title })).toBeVisible();
	await expect(page.getByText('Reserved', { exact: true })).toBeVisible();
	expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
	await page.getByRole('link', { name: 'Back to listings' }).click();
	await expect(page.getByRole('link', { name: keyboard.title })).toBeVisible();
	expect(new URL(page.url()).searchParams.get('cursor')).toBe(cursor);
	await page.getByRole('link', { name: 'First page' }).click();
	await expect(page.getByRole('link', { name: book.title })).toBeVisible();
	expect(new URL(page.url()).searchParams.get('cursor')).toBeNull();
});

test('FR-DISC-02/03/04: search validates prices and restores filters, sorting and results on reload', async ({
	page,
	context,
	baseURL
}) => {
	const api = await mockListings(context, baseURL);
	await page.goto('/listings?cursor=' + cursor);
	await expect(page.getByRole('link', { name: keyboard.title })).toBeVisible();
	await page.getByLabel('Keyword').fill('campus & lab');
	await page.getByLabel('Category', { exact: true }).selectOption('BOOKS');
	await page.getByLabel('Condition', { exact: true }).selectOption('LIKE_NEW');
	await page.getByLabel('Exchange type').selectOption('SALE');
	await page.getByLabel('Sort by').selectOption('priceAsc');
	await page.getByText('Price filters', { exact: true }).click();
	await page.getByLabel('Minimum price (₩)').fill('10000');
	const maximum = page.getByLabel('Maximum price (₩)');
	await maximum.fill('5000');
	const searchesBefore = api.searches.length;
	await page.getByRole('searchbox', { name: 'Keyword', exact: true }).press('Enter');
	await expect(maximum).toBeFocused();
	await expect(maximum).toHaveAccessibleDescription(
		'Maximum price must be at least the minimum price.'
	);
	expect(api.searches).toHaveLength(searchesBefore);

	await maximum.fill('15000');
	await page.getByRole('button', { name: 'Search', exact: true }).click();
	await expect(page.getByRole('link', { name: book.title })).toBeVisible();
	expect(Object.fromEntries(api.searches.at(-1) ?? [])).toEqual({
		q: 'campus & lab',
		category: 'BOOKS',
		condition: 'LIKE_NEW',
		exchangeType: 'SALE',
		minPrice: '10000',
		maxPrice: '15000',
		sort: 'priceAsc'
	});
	await page.reload();
	await expect(page.getByRole('link', { name: book.title })).toBeVisible();
	await expect(page.getByLabel('Keyword')).toHaveValue('campus & lab');
	await expect(page.getByLabel('Sort by')).toHaveValue('priceAsc');
	await expect(maximum).toHaveValue('15000');
	await page.getByRole('link', { name: book.title }).click();
	await expect(page.getByRole('heading', { name: book.title, level: 1 })).toBeVisible();
	await page.getByRole('link', { name: 'Back to listings' }).click();
	await expect(page.getByLabel('Category', { exact: true })).toHaveValue('BOOKS');
	await page.getByRole('link', { name: 'Reset filters' }).click();
	await expect(page.getByRole('link', { name: lamp.title })).toBeVisible();
	expect(new URL(page.url()).search).toBe('');
});

test('FR-DISC-05/06: detail displays the listing, switches its photos and handles removed items', async ({
	page,
	context,
	baseURL
}) => {
	const api = await mockListings(context, baseURL);
	const response = await page.goto('/listings/' + book.id);
	expect(response?.headers()['cache-control']).toContain('no-store');
	expect(await response?.text()).not.toContain(book.title);
	await expect(page.getByRole('heading', { name: book.title, level: 1 })).toBeVisible();
	await expect(page.getByText(book.description)).toBeVisible();
	await expect(page.getByText(book.owner.displayName)).toBeVisible();
	await expect(
		page.getByText('Any payment and the item handover take place outside Karketplace.')
	).toBeVisible();
	await expect(
		page.getByRole('region', { name: 'Listing details' }).getByText('₩12,000')
	).toBeVisible();
	await expect(
		page.getByRole('region', { name: 'Listing details' }).getByText('Available', { exact: true })
	).toBeVisible();
	const first = page.getByRole('img', { name: book.images[0].alt });
	await expect(first).toHaveJSProperty('naturalWidth', 1);
	const second = page.getByRole('button', { name: 'Show photo 2 of 2' });
	await second.focus();
	await second.press('Enter');
	await expect(second).toHaveAttribute('aria-pressed', 'true');
	await expect(page.getByRole('img', { name: book.images[1].alt })).toHaveJSProperty(
		'naturalWidth',
		1
	);
	expect(api.details).toEqual([listingPath(book.id)]);

	await page.goto('/listings/removed');
	await expect(page.getByRole('heading', { name: 'Listing unavailable', level: 1 })).toBeVisible();
	await expect(page.getByRole('alert')).toContainText('removed and is no longer available');
});

test('FR-DISC-01/06: discovery shows empty results and offers retry after read failures', async ({
	page,
	context,
	baseURL
}) => {
	const api = await mockListings(context, baseURL);
	await page.goto('/listings?q=no-results');
	await expect(page.getByRole('heading', { name: 'No matching listings' })).toBeVisible();
	await expect(page.getByRole('link', { name: book.title })).toHaveCount(0);
	api.failList = true;
	await page.getByRole('link', { name: 'Reset filters' }).click();
	await expect(page.getByRole('alert')).toContainText('Listings could not be loaded');
	api.failList = false;
	await page.getByRole('button', { name: 'Try again' }).click();
	await expect(page.getByRole('link', { name: book.title })).toBeVisible();

	api.failDetail = true;
	await page.getByRole('link', { name: book.title }).click();
	await expect(
		page.getByRole('heading', { name: 'Listing could not be loaded', level: 1 })
	).toBeVisible();
	api.failDetail = false;
	await page.getByRole('button', { name: 'Try again' }).click();
	await expect(page.getByRole('heading', { name: book.title, level: 1 })).toBeVisible();
});

test('desktop listing details stay in place while the catalog scrolls', async ({
	page,
	context,
	baseURL
}) => {
	await mockListings(context, baseURL);
	await context.route('**/api/v1/listings*', (route) => {
		if (new URL(route.request().url()).pathname !== '/api/v1/listings') return route.fallback();
		return route.fulfill({
			json: {
				data: [
					...Array.from({ length: 11 }, (_, i) => ({
						...lamp,
						id: 'scroll-item-' + i,
						title: 'Scroll item ' + i
					})),
					lamp
				],
				page: { nextCursor: null }
			}
		});
	});
	await page.setViewportSize({ width: 1440, height: 900 });
	await page.goto('/listings/' + book.id);
	const details = page.getByRole('region', { name: 'Listing details', exact: true });
	await expect(details.getByRole('heading', { name: book.title, level: 1 })).toBeVisible();
	await page.evaluate(() => document.fonts.ready);
	await expect(details).toHaveCSS('width', '360px');
	await page.setViewportSize({ width: 1920, height: 900 });
	await expect(details).toHaveCSS('width', '360px');
	await page.setViewportSize({ width: 1440, height: 900 });
	const before = await details.boundingBox();
	await page.mouse.move(400, 500);
	await page.mouse.wheel(0, 500);
	await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(100);
	await expect
		.poll(async () => Math.abs(((await details.boundingBox())?.y ?? 0) - (before?.y ?? 0)))
		.toBeLessThanOrEqual(1);
	await expect(details).toHaveCSS('overflow-y', 'auto');
	const nextItem = page.getByRole('link', { name: lamp.title, exact: true });
	await nextItem.scrollIntoViewIfNeeded();
	const scrollBeforeSelection = await page.evaluate(() => window.scrollY);
	await nextItem.click();
	await expect(details.getByRole('heading', { name: lamp.title, level: 1 })).toBeVisible();
	expect(await page.evaluate(() => window.scrollY)).toBe(scrollBeforeSelection);
	await page.setViewportSize({ width: 390, height: 844 });
	await expect(details).toHaveCSS('position', 'static');
});
