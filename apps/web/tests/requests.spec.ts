import { expect, test, type BrowserContext } from '@playwright/test';
import {
	API_PREFIX,
	AUTH_PATHS,
	REQUESTS_PATH,
	SESSION_COOKIE,
	requestPath,
	type CurrentUser,
	type ItemRequest,
	type RequestInput
} from '@karketplace/contracts';

const student: CurrentUser = {
	id: 'requester',
	displayName: 'Student Requester',
	email: 'requester@kaist.ac.kr',
	role: 'STUDENT',
	verifiedAt: '2026-11-19T00:00:00Z',
	joinedAt: '2026-11-18T00:00:00Z',
	restrictions: []
};
const own: ItemRequest = {
	id: 'own-lamp',
	requester: { id: student.id, displayName: student.displayName },
	title: 'Desk lamp wanted',
	description: 'Any lamp for a small desk is fine.',
	category: 'ELECTRONICS',
	desiredCondition: null,
	maxPrice: null,
	deadline: null,
	status: 'ACTIVE',
	closeReason: null,
	createdAt: '2026-11-20T00:00:00Z',
	updatedAt: '2026-11-20T00:00:00Z'
};
const sooner = {
	...own,
	id: 'physics-book',
	requester: { id: 'peer', displayName: 'Another Student' },
	title: 'Physics textbook',
	description: 'Used physics textbook for class.',
	category: 'BOOKS',
	desiredCondition: 'USED',
	maxPrice: 15000,
	deadline: '2098-11-21'
} satisfies ItemRequest;
const later = {
	...sooner,
	id: 'physics-guide',
	title: 'Physics lab guide',
	deadline: '2098-11-29'
} satisfies ItemRequest;
const expired: ItemRequest = {
	...sooner,
	id: 'expired-book',
	title: 'Expired physics request',
	deadline: '2000-11-20',
	status: 'CANCELED',
	closeReason: 'EXPIRED'
};
const nextCursor = 'request_page_one-next';

async function mockBoard(context: BrowserContext, baseURL: string | undefined, signedIn = true) {
	if (!baseURL) throw new Error('A base URL is required for the request tests.');
	if (signedIn)
		await context.addCookies([
			{ name: SESSION_COOKIE, value: 'request-fixture', url: baseURL, httpOnly: true }
		]);
	const otherOwned = { ...own, id: 'own-chair', title: 'Chair wanted' };
	const items = new Map([own, otherOwned, sooner, later, expired].map((item) => [item.id, item]));
	const server = {
		searches: [] as URLSearchParams[],
		created: [] as RequestInput[],
		updated: [] as RequestInput[],
		commands: [] as string[],
		responses: [] as string[],
		responseAttempts: 0,
		failResponse: false
	};
	await context.route('**' + API_PREFIX + '/**', async (route) => {
		const request = route.request();
		const url = new URL(request.url());
		const path = url.pathname.slice(API_PREFIX.length);
		const method = request.method();
		if (path === AUTH_PATHS.getMe) {
			return signedIn ? route.fulfill({ json: { data: student } }) : route.fulfill({ status: 401 });
		}
		if (path === REQUESTS_PATH) {
			if (method === 'POST') {
				const input = request.postDataJSON() as RequestInput;
				const saved = { ...own, ...input, id: 'new-request' };
				items.set(saved.id, saved);
				server.created.push(input);
				return route.fulfill({ status: 201, json: { data: saved } });
			}
			const params = url.searchParams;
			server.searches.push(params);
			const q = params.get('q')?.toLowerCase();
			const matching = [...items.values()].filter(
				(item) =>
					item.status === 'ACTIVE' &&
					(!q || (item.title + ' ' + item.description).toLowerCase().includes(q)) &&
					(!params.has('category') || item.category === params.get('category')) &&
					(!params.has('desiredCondition') ||
						item.desiredCondition === params.get('desiredCondition'))
			);
			if (params.get('sort') === 'deadline')
				matching.sort((a, b) => (a.deadline ?? '9999').localeCompare(b.deadline ?? '9999'));
			const index = params.get('cursor') === nextCursor ? 1 : 0;
			return route.fulfill({
				json: {
					data: matching.slice(index, index + 1),
					page: { nextCursor: index === 0 && matching.length > 1 ? nextCursor : null }
				}
			});
		}
		const [, , id, action] = path.split('/');
		const item = items.get(id);
		if (!item) return route.fulfill({ status: 404 });
		if (method === 'GET') return route.fulfill({ json: { data: item } });
		if (action === 'responses') {
			server.responseAttempts++;
			if (server.failResponse) return route.fulfill({ status: 503 });
			const { message } = request.postDataJSON() as { message: string };
			server.responses.push(message);
			return route.fulfill({
				status: 201,
				json: { data: { conversationId: 'request-conversation' } }
			});
		}
		if (method === 'PATCH') {
			const input = request.postDataJSON() as RequestInput;
			const updated = { ...item, ...input };
			items.set(id, updated);
			server.updated.push(input);
			return route.fulfill({ json: { data: updated } });
		}
		const updated: ItemRequest =
			method === 'DELETE'
				? { ...item, status: 'REMOVED', closeReason: 'REMOVED' }
				: action === 'fulfill'
					? { ...item, status: 'FULFILLED', closeReason: 'FULFILLED_BY_OWNER' }
					: { ...item, status: 'CANCELED', closeReason: 'CANCELED_BY_OWNER' };
		items.set(id, updated);
		server.commands.push(id + ':' + (action ?? 'remove'));
		return route.fulfill({ json: { data: updated } });
	});
	return server;
}

test('FR-REQ-01/03: a guest is directed to sign-in with the request page as the return path', async ({
	page,
	context,
	baseURL
}) => {
	const server = await mockBoard(context, baseURL, false);
	await page.goto('/requests?category=BOOKS');
	await expect(page.getByRole('heading', { name: 'Sign in', exact: true })).toBeVisible();
	expect(new URL(page.url()).searchParams.get('next')).toBe('/requests?category=BOOKS');
	expect(server.searches).toHaveLength(0);
});

test('a sparse request grid keeps the normal desktop card size', async ({
	page,
	context,
	baseURL
}) => {
	await mockBoard(context, baseURL);
	await page.setViewportSize({ width: 1707, height: 900 });
	await page.goto('/requests');
	await expect(page.getByRole('link', { name: 'Desk lamp wanted' })).toBeVisible();
	const image = page.locator('.market-results .market-result-image');
	await expect(image).toHaveCount(1);
	const bounds = await image.boundingBox();
	expect(bounds?.width).toBeLessThan(256);
	expect(bounds?.height).toBeLessThan(256);
});

test('FR-REQ-03/09: requests use API filters, order and cursor and retain the search on return @compatibility', async ({
	page,
	context,
	baseURL
}) => {
	const server = await mockBoard(context, baseURL);
	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto('/account');
	await page
		.getByRole('navigation', { name: 'Quick' })
		.getByRole('link', { name: 'Requests' })
		.click();
	await expect(page.getByRole('heading', { name: 'Requests', exact: true })).toBeVisible();
	await page.getByLabel('Keyword').fill('physics');
	await page.getByLabel('Category', { exact: true }).selectOption('BOOKS');
	await page.getByLabel('Condition', { exact: true }).selectOption('USED');
	await page.getByLabel('Sort by').selectOption('deadline');
	await page.getByRole('button', { name: 'Search', exact: true }).click();
	await expect(page.getByRole('link', { name: sooner.title })).toBeVisible();
	expect(Object.fromEntries(server.searches.at(-1) ?? [])).toEqual({
		q: 'physics',
		category: 'BOOKS',
		desiredCondition: 'USED',
		sort: 'deadline'
	});
	await page.getByRole('link', { name: 'Next page' }).click();
	await expect(page.getByRole('link', { name: later.title })).toBeVisible();
	expect(server.searches.at(-1)?.get('cursor')).toBe(nextCursor);
	await page.getByRole('link', { name: later.title }).click();
	await expect(page.getByRole('heading', { name: later.title })).toBeVisible();
	expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
	await page.getByRole('link', { name: 'Back to requests' }).click();
	await expect(page.getByRole('link', { name: later.title })).toBeVisible();
	await page.reload();
	await expect(page.getByRole('link', { name: later.title })).toBeVisible();
	await expect(page.getByLabel('Sort by')).toHaveValue('deadline');
	expect(new URL(page.url()).searchParams.get('cursor')).toBe(nextCursor);
});

test('FR-REQ-01/02: required description, optional fields, zero budget and deadline validation', async ({
	page,
	context,
	baseURL
}) => {
	const server = await mockBoard(context, baseURL);
	await page.goto('/requests/new');
	const description = page.getByLabel('Description', { exact: true });
	await page.getByRole('button', { name: 'Post request' }).click();
	await expect(description).toBeFocused();
	await expect(description).toHaveAccessibleDescription('Describe what you are looking for.');
	expect(server.created).toHaveLength(0);
	await description.fill('I need a spare charger.');
	await page.getByRole('button', { name: 'Post request' }).click();
	await expect(page.getByRole('heading', { name: 'Item request', exact: true })).toBeVisible();
	expect(server.created).toEqual([
		{
			title: null,
			description: 'I need a spare charger.',
			category: null,
			maxPrice: null,
			desiredCondition: null,
			deadline: null
		}
	]);

	await page.getByRole('link', { name: 'Edit request' }).click();
	await expect(description).toHaveValue('I need a spare charger.');
	await page.getByLabel(/^Title/).fill('Laptop charger wanted');
	await page
		.locator('label')
		.filter({ has: page.locator('input[name="category"][value="ELECTRONICS"]') })
		.click();
	await page
		.locator('label')
		.filter({ has: page.locator('input[name="desiredCondition"][value="USED"]') })
		.click();
	await page.getByLabel(/^Maximum budget/).fill('0');
	const deadline = page.getByLabel(/^Deadline/);
	await deadline.fill('2000-01-01');
	await page.getByRole('button', { name: 'Save changes' }).click();
	await expect(deadline).toHaveAccessibleDescription(/Choose today or a future date in Korea time/);
	expect(server.updated).toHaveLength(0);
	await deadline.fill('2098-11-30');
	await page.getByRole('button', { name: 'Save changes' }).click();
	await expect(page.getByRole('heading', { name: 'Laptop charger wanted' })).toBeVisible();
	expect(server.updated[0]).toMatchObject({
		category: 'ELECTRONICS',
		maxPrice: 0,
		desiredCondition: 'USED',
		deadline: '2098-11-30'
	});
	await expect(page.getByText('₩0', { exact: true })).toBeVisible();
});

test('FR-REQ-04/07: a non-owner can send a private response and retains the message on failure', async ({
	page,
	context,
	baseURL
}) => {
	const server = await mockBoard(context, baseURL);
	await page.goto(requestPath(sooner.id) + '/edit');
	await expect(page.getByRole('alert')).toContainText('Only the requester can edit this request');
	expect(server.updated).toHaveLength(0);
	await page.goto(requestPath(sooner.id));
	await expect(page.getByRole('link', { name: 'Edit request' })).toHaveCount(0);
	const message = page.getByLabel('Message', { exact: true });
	const send = page.getByRole('button', { name: 'Send response' });
	await expect(message).toHaveAccessibleDescription(/Keep passwords and private contact details/);
	await send.click();
	await expect(message).toBeFocused();
	expect(server.responseAttempts).toBe(0);
	server.failResponse = true;
	await message.fill('  I can give you my physics book.  ');
	await send.click();
	await expect(page.getByRole('alert')).toContainText('cannot be reached');
	await expect(message).toHaveValue('  I can give you my physics book.  ');
	server.failResponse = false;
	await send.evaluate((button: HTMLButtonElement) => {
		button.form?.requestSubmit();
		button.form?.requestSubmit();
	});
	await expect(page.getByText('Response sent', { exact: true })).toBeVisible();
	await expect(page.getByRole('link', { name: 'Open conversation' })).toHaveAttribute(
		'href',
		'/conversations/request-conversation'
	);
	expect(server.responses).toEqual(['I can give you my physics book.']);
	expect(server.responseAttempts).toBe(2);
	expect(new URL(page.url()).pathname).toBe(requestPath(sooner.id));
});

test('FR-REQ-05/06: fulfillment, cancellation and removal are confirmed owner actions', async ({
	page,
	context,
	baseURL
}) => {
	const server = await mockBoard(context, baseURL);
	await page.goto(requestPath(own.id));
	await page.getByRole('button', { name: 'Mark fulfilled' }).click();
	await page.getByRole('button', { name: 'Keep request' }).click();
	expect(server.commands).toHaveLength(0);
	await page.getByRole('button', { name: 'Mark fulfilled' }).click();
	await page.getByRole('button', { name: 'Confirm fulfillment' }).click();
	await expect(page.getByText('Fulfilled', { exact: true })).toBeVisible();
	await expect(page.getByRole('link', { name: 'Edit request' })).toHaveCount(0);
	await page.getByRole('button', { name: 'Remove request' }).click();
	await page.getByRole('button', { name: 'Confirm removal' }).click();
	await expect(page.getByText('Removed', { exact: true })).toBeVisible();
	await page.goto('/requests/own-chair');
	await page.getByRole('button', { name: 'Cancel request', exact: true }).click();
	await page.getByRole('button', { name: 'Confirm cancellation' }).click();
	await expect(page.getByText('Canceled', { exact: true })).toBeVisible();
	expect(server.commands).toEqual(['own-lamp:fulfill', 'own-lamp:remove', 'own-chair:cancel']);
});

test('FR-REQ-06/08: an API-expired request shows its reason and has no response form', async ({
	page,
	context,
	baseURL
}) => {
	const server = await mockBoard(context, baseURL);
	await page.goto(requestPath(expired.id));
	await expect(page.getByText('Canceled', { exact: true })).toBeVisible();
	await expect(page.getByText('The deadline passed and the request expired.')).toBeVisible();
	await expect(page.getByRole('button', { name: 'Send response' })).toHaveCount(0);
	await page.goto('/requests?q=Expired');
	await expect(page.getByRole('heading', { name: 'No matching requests' })).toBeVisible();
	expect(server.responseAttempts).toBe(0);
});

test('desktop request details stay fixed and selecting another request preserves catalog scroll', async ({
	page,
	context,
	baseURL
}) => {
	await mockBoard(context, baseURL);
	await context.route('**/api/v1/requests*', (route) => {
		if (new URL(route.request().url()).pathname !== '/api/v1/requests') return route.fallback();
		return route.fulfill({
			json: {
				data: [
					...Array.from({ length: 11 }, (_, i) => ({
						...sooner,
						id: 'scroll-request-' + i,
						title: 'Scroll request ' + i
					})),
					later
				],
				page: { nextCursor: null }
			}
		});
	});
	await page.setViewportSize({ width: 1440, height: 900 });
	await page.goto('/requests/' + sooner.id);
	const details = page.getByRole('region', { name: 'Request details', exact: true });
	await expect(details.getByRole('heading', { name: sooner.title, level: 1 })).toBeVisible();
	await page.evaluate(() => document.fonts.ready);
	const before = await details.boundingBox();
	await page.mouse.move(400, 500);
	await page.mouse.wheel(0, 500);
	await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(100);
	await expect
		.poll(async () => Math.abs(((await details.boundingBox())?.y ?? 0) - (before?.y ?? 0)))
		.toBeLessThanOrEqual(1);
	const next = page.getByRole('link', { name: later.title, exact: true });
	await next.scrollIntoViewIfNeeded();
	const scrollBeforeSelection = await page.evaluate(() => window.scrollY);
	await next.click();
	await expect(details.getByRole('heading', { name: later.title, level: 1 })).toBeVisible();
	expect(await page.evaluate(() => window.scrollY)).toBe(scrollBeforeSelection);
	await expect(details).toHaveCSS('overflow-y', 'auto');
	await page.setViewportSize({ width: 390, height: 844 });
	await expect(details).toHaveCSS('position', 'static');
});
