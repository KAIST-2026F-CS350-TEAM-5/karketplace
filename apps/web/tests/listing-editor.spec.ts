import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import {
	API_PREFIX,
	AUTH_PATHS,
	IMAGE_UPLOAD_FIELD,
	IMAGE_UPLOAD_PATH,
	LISTINGS_PATH,
	MAX_LISTING_IMAGES,
	SESSION_COOKIE,
	externalCompletionPath,
	imagePath,
	listingPath,
	versionEtag,
	type CurrentUser,
	type Listing,
	type ListingInput,
	type ListingStatus
} from '@karketplace/contracts';

const student: CurrentUser = {
	id: 'seller',
	displayName: 'Student Seller',
	email: 'seller@kaist.ac.kr',
	role: 'STUDENT',
	verifiedAt: '2026-11-18T00:00:00Z',
	joinedAt: '2026-11-17T00:00:00Z',
	restrictions: []
};
const draft: Listing = {
	id: 'desk-lamp',
	owner: { id: student.id, displayName: student.displayName },
	title: 'Second hand lamp',
	description: 'Works perfectly.',
	category: 'ELECTRONICS',
	condition: 'USED',
	exchangeType: 'SALE',
	price: 5000,
	status: 'AVAILABLE',
	images: [
		{
			id: 'original-photo',
			url: API_PREFIX + imagePath('original-photo'),
			alt: 'Desk lamp',
			position: 0
		}
	],
	version: 1,
	createdAt: '2026-11-19T01:00:00Z',
	updatedAt: '2026-11-19T01:00:00Z',
	completedExternally: false
};
const photoBytes = Buffer.from(
	'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLttAAAAABJRU5ErkJggg==',
	'base64'
);
const photo = (name: string) => ({ name, mimeType: 'image/png', buffer: photoBytes });

function applyInput(existing: Listing, input: ListingInput): Listing {
	return {
		...existing,
		...input,
		version: existing.version + 1,
		images: input.images.map(({ id, alt }, position) => ({
			id,
			alt: alt || input.title,
			position,
			url: API_PREFIX + imagePath(id)
		}))
	};
}

async function mockEditor(
	context: BrowserContext,
	baseURL: string | undefined,
	status: ListingStatus = 'AVAILABLE'
) {
	if (!baseURL) throw new Error('The browser test needs its configured baseURL.');
	await context.addCookies([
		{ name: SESSION_COOKIE, value: 'editor-fixture', url: baseURL, httpOnly: true }
	]);
	const server = {
		listing: { ...draft, status },
		published: null as Listing | null,
		uploads: [] as string[],
		failedUpload: '',
		creates: [] as ListingInput[],
		edits: [] as string[],
		ownerCommands: [] as string[]
	};
	const other = {
		...draft,
		id: 'peer-lamp',
		title: 'Another student’s lamp',
		owner: { id: 'peer', displayName: 'Peer' }
	};
	await context.route('**' + API_PREFIX + '/**', async (route) => {
		const request = route.request();
		const path = new URL(request.url()).pathname.slice(API_PREFIX.length);
		const method = request.method();
		if (path === AUTH_PATHS.getMe) return route.fulfill({ json: { data: student } });
		if (path.startsWith('/images/'))
			return route.fulfill({ contentType: 'image/png', body: photoBytes });
		if (path === IMAGE_UPLOAD_PATH && method === 'POST') {
			const body = request.postDataBuffer();
			const contentType = await request.headerValue('content-type');
			if (!body || !contentType) throw new Error('Expected a multipart upload.');
			const response = new Response(new Uint8Array(body), {
				headers: { 'Content-Type': contentType }
			});
			const data = await response.formData();
			const file = data.get(IMAGE_UPLOAD_FIELD);
			if (!(file instanceof File) || file.type !== 'image/png')
				throw new Error('Expected the original PNG file.');
			server.uploads.push(file.name);
			if (file.name === server.failedUpload) {
				return route.fulfill({
					status: 507,
					json: { error: { code: 'STORAGE_FULL', message: 'Photo storage is full.' } }
				});
			}
			const id = 'uploaded-' + server.uploads.length;
			return route.fulfill({
				status: 201,
				json: { data: { id, url: API_PREFIX + imagePath(id) } }
			});
		}
		if (path === LISTINGS_PATH) {
			if (method === 'POST') {
				const input = request.postDataJSON() as ListingInput;
				server.creates.push(input);
				server.published = applyInput(
					{ ...draft, id: 'new-listing', status: 'AVAILABLE', version: 0 },
					input
				);
				return route.fulfill({ status: 201, json: { data: server.published } });
			}
			const listings = [server.listing, other, server.published].filter(
				(item) => item?.status === 'AVAILABLE' || item?.status === 'RESERVED'
			);
			return route.fulfill({ json: { data: listings, page: { nextCursor: null } } });
		}
		if (path === listingPath(other.id)) return route.fulfill({ json: { data: other } });
		if (server.published && path === listingPath(server.published.id))
			return route.fulfill({ json: { data: server.published } });
		if (path === listingPath(draft.id)) {
			if (method === 'PATCH') {
				const version = (await request.headerValue('if-match')) ?? '';
				server.edits.push(version);
				if (version !== versionEtag(server.listing.version))
					return route.fulfill({
						status: 409,
						json: {
							error: {
								code: 'CONFLICT',
								message: 'This listing changed since you opened it. Your edits are kept.'
							}
						}
					});
				server.listing = applyInput(server.listing, request.postDataJSON() as ListingInput);
			} else if (method === 'DELETE') {
				server.ownerCommands.push('remove');
				server.listing = {
					...server.listing,
					status: 'REMOVED',
					version: server.listing.version + 1
				};
			}
			return route.fulfill({ json: { data: server.listing } });
		}
		if (path === externalCompletionPath(draft.id) && method === 'POST') {
			server.ownerCommands.push('complete');
			server.listing = {
				...server.listing,
				status: 'COMPLETED',
				completedExternally: true,
				version: server.listing.version + 1
			};
			return route.fulfill({ json: { data: server.listing } });
		}
		return route.fulfill({ status: 404 });
	});
	return server;
}

async function fillNewListing(page: Page, exchangeType: 'SALE' | 'GIVEAWAY') {
	await page.getByLabel('Title', { exact: true }).fill('Campus desk lamp');
	await page
		.locator('label')
		.filter({ has: page.locator('input[name="category"][value="ELECTRONICS"]') })
		.click();
	await page
		.locator('label')
		.filter({ has: page.locator('input[name="condition"][value="USED"]') })
		.click();
	await page
		.locator('label')
		.filter({ has: page.locator('input[name="exchangeType"][value="' + exchangeType + '"]') })
		.click();
	if (exchangeType === 'SALE') await page.getByLabel('Price (₩)').fill('12000');
	await page.getByLabel('Description', { exact: true }).fill('A bright lamp for studying.');
}

test('FR-LIST-01/02/04/08: the sale editor validates inputs and publishes ordered photos once @compatibility', async ({
	page,
	context,
	baseURL
}) => {
	const server = await mockEditor(context, baseURL);
	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto('/listings');
	await page.getByRole('link', { name: 'New listing' }).click();
	const publish = page.getByRole('button', { name: 'Publish listing' });
	await publish.click();
	await expect(page.getByLabel('Title', { exact: true })).toBeFocused();
	expect(server.creates).toHaveLength(0);
	expect(server.uploads).toHaveLength(0);
	await fillNewListing(page, 'SALE');
	await page.getByLabel('Price (₩)').fill('1.5');
	await publish.click();
	await expect(page.getByLabel('Price (₩)')).toBeFocused();
	await expect(page.getByLabel('Photos', { exact: true })).toHaveAccessibleDescription(
		/Add at least one photo/
	);
	await page.getByLabel('Price (₩)').fill('12000');
	await page
		.getByLabel('Photos', { exact: true })
		.setInputFiles([photo('front.png'), photo('back.png')]);
	await page.getByLabel(/Photo 2 description/).fill('Back of the lamp');
	await page.getByRole('button', { name: 'Move photo 2 earlier' }).click();
	await expect(page.getByLabel(/Photo 1 description/)).toHaveValue('Back of the lamp');
	expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
	await publish.evaluate((button: HTMLButtonElement) => {
		button.form?.requestSubmit();
		button.form?.requestSubmit();
	});
	await expect(page.getByRole('heading', { name: 'Campus desk lamp', level: 1 })).toBeVisible();
	expect(server.uploads).toEqual(['back.png', 'front.png']);
	expect(server.creates).toHaveLength(1);
	expect(server.creates[0]).toMatchObject({
		exchangeType: 'SALE',
		price: 12000,
		images: [
			{ id: 'uploaded-1', alt: 'Back of the lamp' },
			{ id: 'uploaded-2', alt: '' }
		]
	});
});

test('FR-LIST-03/09: failed giveaway uploads keep the draft and reuse successful uploads', async ({
	page,
	context,
	baseURL
}) => {
	const server = await mockEditor(context, baseURL);
	server.failedUpload = 'back.png';
	await page.goto('/listings/new');
	await fillNewListing(page, 'GIVEAWAY');
	await expect(page.getByLabel('Price (₩)')).toHaveCount(0);
	await page
		.getByLabel('Photos', { exact: true })
		.setInputFiles([photo('front.png'), photo('back.png')]);
	const publish = page.getByRole('button', { name: 'Publish listing' });
	await publish.click();
	await expect(page.getByRole('alert')).toContainText('Photo 2 could not be uploaded');
	await expect(page.getByText('Photo 2. Photo storage is full.')).toBeVisible();
	await expect(page.getByLabel('Title', { exact: true })).toHaveValue('Campus desk lamp');
	expect(server.creates).toHaveLength(0);
	server.failedUpload = '';
	await publish.click();
	await expect(
		page.getByRole('region', { name: 'Listing details' }).getByText('Free', { exact: true })
	).toBeVisible();
	expect(server.uploads).toEqual(['front.png', 'back.png', 'back.png']);
	expect(server.creates[0]).toMatchObject({ exchangeType: 'GIVEAWAY', price: null });
});

test('FR-LIST-09: unsupported and excess photos are rejected before any upload', async ({
	page,
	context,
	baseURL
}) => {
	const server = await mockEditor(context, baseURL);
	await page.goto('/listings/new');
	const picker = page.getByLabel('Photos', { exact: true });
	await picker.setInputFiles([
		{ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('text') }
	]);
	await expect(page.getByRole('alert')).toContainText('must be a JPEG, PNG or WebP image');
	await picker.setInputFiles(
		Array.from({ length: MAX_LISTING_IMAGES + 1 }, (_, i) => photo(i + '.png'))
	);
	const photos = page.getByRole('list', { name: 'Listing photos in display order' });
	await expect(page.getByRole('alert')).toContainText('A listing can have up to 7 photos');
	await expect(photos.getByRole('listitem')).toHaveCount(MAX_LISTING_IMAGES);
	await page.getByRole('button', { name: 'Remove photo 7' }).click();
	await expect(photos.getByRole('listitem')).toHaveCount(MAX_LISTING_IMAGES - 1);
	expect(server.uploads).toHaveLength(0);
});

test('FR-LIST-05: an edit preserves its input across focus and a stale version until an explicit reload', async ({
	page,
	context,
	baseURL
}) => {
	const server = await mockEditor(context, baseURL);
	await page.goto('/listings/' + draft.id);
	await page.getByRole('link', { name: 'Edit listing' }).click();
	const title = page.getByLabel('Title', { exact: true });
	await expect(title).toHaveValue(draft.title);
	await title.fill('My unsaved changes');
	const sessionCheck = page.waitForResponse(
		(response) => new URL(response.url()).pathname === API_PREFIX + AUTH_PATHS.getMe
	);
	await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
	await sessionCheck;
	await expect(title).toHaveValue('My unsaved changes');

	server.listing = { ...server.listing, title: 'Edited somewhere else', version: 2 };
	const save = page.getByRole('button', { name: 'Save changes' });
	await save.click();
	await expect(page.getByRole('alert')).toContainText('Your edits are kept');
	await expect(title).toHaveValue('My unsaved changes');
	expect(server.edits).toEqual(['"1"']);
	await page.getByRole('button', { name: 'Load latest version' }).click();
	await expect(title).toHaveValue('Edited somewhere else');
	await title.fill('Final edited lamp');
	await save.click();
	await expect(page.getByRole('heading', { name: 'Final edited lamp', level: 1 })).toBeVisible();
	expect(server.edits).toEqual(['"1"', '"2"']);
	expect(server.listing.images[0].id).toBe('original-photo');
});

test('FR-LIST-05/07: non-owners cannot edit and reserved items can be removed only after confirmation', async ({
	page,
	context,
	baseURL
}) => {
	const server = await mockEditor(context, baseURL, 'RESERVED');
	await page.goto('/listings/peer-lamp');
	await expect(
		page.getByRole('heading', { name: 'Another student’s lamp', level: 1 })
	).toBeVisible();
	await expect(page.getByRole('link', { name: 'Edit listing' })).toHaveCount(0);
	await page.goto('/listings/peer-lamp/edit');
	await expect(page.getByRole('alert')).toContainText('Only the student who posted the listing');
	await expect(page.getByRole('button', { name: 'Save changes' })).toHaveCount(0);
	expect(server.edits).toHaveLength(0);

	await page.goto('/listings/' + draft.id);
	await expect(page.getByRole('link', { name: 'Edit listing' })).toBeVisible();
	await expect(page.getByRole('button', { name: 'Mark completed elsewhere' })).toHaveCount(0);
	const remove = page.getByRole('button', { name: 'Remove listing' });
	await remove.click();
	await expect(page.getByRole('heading', { name: 'Remove this listing?' })).toBeVisible();
	await page.getByRole('button', { name: 'Cancel', exact: true }).click();
	expect(server.ownerCommands).toHaveLength(0);
	await remove.click();
	await page.getByRole('button', { name: 'Confirm removal' }).click();
	await expect(page.getByText('Removed', { exact: true })).toBeVisible();
	expect(server.ownerCommands).toEqual(['remove']);
	await page.getByRole('link', { name: 'Back to listings' }).click();
	await expect(page.getByRole('link', { name: 'Another student’s lamp' })).toBeVisible();
	await expect(page.getByRole('link', { name: draft.title })).toHaveCount(0);
});

test('FR-LIST-06: an owner can complete an available listing exchanged elsewhere', async ({
	page,
	context,
	baseURL
}) => {
	const server = await mockEditor(context, baseURL);
	await page.goto('/listings/' + draft.id);
	await page.getByRole('button', { name: 'Mark completed elsewhere' }).click();
	await expect(page.getByRole('heading', { name: 'Mark as completed elsewhere?' })).toBeVisible();
	expect(server.ownerCommands).toHaveLength(0);
	await page.getByRole('button', { name: 'Confirm completion' }).click();
	await expect(page.getByText('Completed', { exact: true })).toBeVisible();
	await expect(page.getByRole('link', { name: 'Edit listing' })).toHaveCount(0);
	expect(server.ownerCommands).toEqual(['complete']);
});
