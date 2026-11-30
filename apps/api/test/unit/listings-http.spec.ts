/**
 * The photo and listing routes through the real HTTP pipeline (origin check, `AuthGuard`, the
 * contract interceptor, multer, the exception filter) with the services over the memory database
 * and object store. Only calls that open no database transaction are made: the test app's
 * transactions would go to a PostgreSQL that is not there.
 */
import { randomUUID } from 'node:crypto';
import { APP_GUARD } from '@nestjs/core';
import { SESSION_COOKIE } from '@karketplace/contracts';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AuditLogService } from '../../src/common/audit/audit-log.service.js';
import { ImageRepository } from '../../src/modules/images/image.repository.js';
import { ImagesController } from '../../src/modules/images/images.controller.js';
import { PrismaImageRepository } from '../../src/modules/images/prisma-image.repository.js';
import { ListingRepository } from '../../src/modules/listings/listing.repository.js';
import { ListingsController } from '../../src/modules/listings/listings.controller.js';
import { PrismaListingRepository } from '../../src/modules/listings/prisma-listing.repository.js';
import { AuthGuard } from '../../src/modules/auth/auth.guard.js';
import { JoseSessionTokens } from '../../src/modules/auth/session-token.js';
import type { UserRecord } from '../../src/modules/users/user.repository.js';
import { startTestApp, testConfig, type TestApp } from './support/http-app.js';
import {
	listingFakes,
	listingProviders,
	memoryTransactionHost,
	type ListingFakes
} from './support/listings.js';

const fakes: ListingFakes = listingFakes();
const tokens = new JoseSessionTokens(testConfig());
let api: TestApp;
let kim: UserRecord;
let lee: UserRecord;
let park: UserRecord;

beforeAll(async () => {
	const host = memoryTransactionHost(fakes.database);
	api = await startTestApp({
		controllers: [ImagesController, ListingsController],
		providers: [
			...listingProviders(fakes),
			// The adapters over the memory database instead of the test app's (absent) PostgreSQL.
			{ provide: ImageRepository, useValue: new PrismaImageRepository(host) },
			{ provide: ListingRepository, useValue: new PrismaListingRepository(host) },
			{ provide: AuditLogService, useValue: { hasEntry: async () => false } },
			{ provide: APP_GUARD, useClass: AuthGuard }
		]
	});
	kim = fakes.users.add({ email: 'kim@kaist.ac.kr', displayName: 'Kim Seller' });
	lee = fakes.users.add({ email: 'lee@kaist.ac.kr' });
	park = fakes.users.add({ email: 'park@kaist.ac.kr' });
	fakes.restrictions.add(park.id, { scope: 'POST_CONTENT', reason: 'Spam' });
});

afterAll(async () => {
	await api.close();
});

async function cookieFor(user: UserRecord): Promise<string> {
	const { token } = await tokens.issue(user.id, user.tokenVersion);
	return `${SESSION_COOKIE}=${token}`;
}

async function call(
	path: string,
	init: { method?: string; cookie?: string; body?: BodyInit; json?: unknown } = {}
) {
	const headers: Record<string, string> = {};
	if (init.cookie) headers.cookie = init.cookie;
	if (init.json !== undefined) headers['content-type'] = 'application/json';
	const response = await fetch(`${api.origin}/api/v1${path}`, {
		method: init.method ?? 'GET',
		headers,
		body: init.json !== undefined ? JSON.stringify(init.json) : init.body
	});
	const type = response.headers.get('content-type') ?? '';
	const body = type.includes('json')
		? ((await response.json()) as Record<string, unknown>)
		: Buffer.from(await response.arrayBuffer());
	return { status: response.status, headers: response.headers, body };
}

function form(field: string, name: string, type: string, bytes: Uint8Array): FormData {
	const data = new FormData();
	data.set(field, new Blob([new Uint8Array(bytes)], { type }), name);
	return data;
}

const png = () =>
	sharp({ create: { width: 40, height: 30, channels: 3, background: '#2878c8' } })
		.png()
		.toBuffer();

const stored = () => ({
	objects: fakes.storage.objects.size,
	rows: fakes.database.listingImage.rows.length
});

const error = (code: string, message: string, extra: Record<string, unknown> = {}) => ({
	error: { code, message, ...extra, requestId: expect.any(String) }
});

describe('FR-LIST-09: a photo is uploaded as multipart form data in the field the web client uses', () => {
	it('stores an accepted photo and answers 201 with its id and URL', async () => {
		const response = await call('/uploads/images', {
			method: 'POST',
			cookie: await cookieFor(kim),
			body: form('file', 'lamp.png', 'image/png', await png())
		});

		expect(response.status).toBe(201);
		const { data } = response.body as { data: { id: string; url: string } };
		expect(data).toEqual({ id: expect.any(String), url: `/api/v1/images/${data.id}` });
		expect(fakes.database.listingImage.find({ id: data.id })).toMatchObject({
			uploaderId: kim.id,
			mimeType: 'image/webp'
		});
	});

	it('refuses a file in another field, or two files, and stores nothing', async () => {
		const before = stored();
		const cookie = await cookieFor(kim);
		const two = form('file', 'a.png', 'image/png', await png());
		two.append('file', new Blob([await png()], { type: 'image/png' }), 'b.png');

		for (const body of [form('photo', 'lamp.png', 'image/png', await png()), two]) {
			const response = await call('/uploads/images', { method: 'POST', cookie, body });
			expect(response).toMatchObject({
				status: 400,
				body: error('VALIDATION', 'The request is not valid.')
			});
		}
		expect(stored()).toEqual(before);
	});

	it('refuses a form with more fields, or longer ones, than a photo needs', async () => {
		const before = stored();
		const cookie = await cookieFor(kim);
		const many = form('file', 'lamp.png', 'image/png', await png());
		for (const name of ['a', 'b', 'c', 'd', 'e', 'f']) many.append(name, 'x');
		const long = form('file', 'lamp.png', 'image/png', await png());
		long.append('note', 'x'.repeat(1025));

		for (const body of [many, long])
			expect(await call('/uploads/images', { method: 'POST', cookie, body })).toMatchObject({
				status: 400,
				body: error('VALIDATION', 'The request is not valid.')
			});
		expect(stored()).toEqual(before);
	});

	it('refuses a file larger than 10 MB with its name in the message', async () => {
		const before = stored();
		const response = await call('/uploads/images', {
			method: 'POST',
			cookie: await cookieFor(kim),
			body: form('file', 'huge.png', 'image/png', new Uint8Array(10 * 1024 * 1024 + 1))
		});

		expect(response).toMatchObject({
			status: 400,
			body: error('VALIDATION', 'huge.png: the file is larger than 10 MB.')
		});
		expect(stored()).toEqual(before);
	});

	it('refuses what is not a photo, naming the file as the browser sent it', async () => {
		const response = await call('/uploads/images', {
			method: 'POST',
			cookie: await cookieFor(kim),
			body: form('file', '강의 노트.txt', 'text/plain', Buffer.from('lecture notes'))
		});

		expect(response).toMatchObject({
			status: 400,
			body: error('VALIDATION', '강의 노트.txt: use a JPEG, PNG or WebP image.')
		});
	});

	it('asks for a photo when the request has none', async () => {
		for (const init of [
			{
				body: (() => {
					const data = new FormData();
					data.set('note', 'x');
					return data;
				})()
			},
			{ json: {} }
		]) {
			const response = await call('/uploads/images', {
				method: 'POST',
				cookie: await cookieFor(kim),
				...init
			});
			expect(response).toMatchObject({
				status: 400,
				body: error('VALIDATION', 'Choose a photo to upload.')
			});
		}
	});

	it('refuses a restricted account, after the size check', async () => {
		const cookie = await cookieFor(park);
		const restricted = await call('/uploads/images', {
			method: 'POST',
			cookie,
			body: form('file', 'lamp.png', 'image/png', await png())
		});
		expect(restricted.status).toBe(403);
		expect((restricted.body as { error: { code: string } }).error.code).toBe('RESTRICTED');

		const tooLarge = await call('/uploads/images', {
			method: 'POST',
			cookie,
			body: form('file', 'huge.png', 'image/png', new Uint8Array(10 * 1024 * 1024 + 1))
		});
		expect(tooLarge.status).toBe(400);
	});
});

describe('SDD 5.4.2: a photo is served with its type and cache headers', () => {
	it('sends the stored bytes privately, with a short cache lifetime', async () => {
		const cookie = await cookieFor(kim);
		const uploaded = await call('/uploads/images', {
			method: 'POST',
			cookie,
			body: form('file', 'lamp.png', 'image/png', await png())
		});
		const { id } = (uploaded.body as { data: { id: string } }).data;
		const row = fakes.database.listingImage.find({ id })!;

		const response = await call(`/images/${id}`, { cookie });

		expect(response.status).toBe(200);
		expect(response.headers.get('content-type')).toBe('image/webp');
		expect(response.headers.get('cache-control')).toBe('private, max-age=300');
		expect(response.headers.get('x-content-type-options')).toBe('nosniff');
		expect(response.headers.get('content-length')).toBe(String(row.sizeBytes));
		expect(response.body).toEqual(fakes.storage.objects.get(row.objectKey)!.body);
	});

	it('answers NOT_FOUND to another student for an upload no listing uses, and for a bad id', async () => {
		const uploaded = await call('/uploads/images', {
			method: 'POST',
			cookie: await cookieFor(kim),
			body: form('file', 'lamp.png', 'image/png', await png())
		});
		const { id } = (uploaded.body as { data: { id: string } }).data;
		const cookie = await cookieFor(lee);

		for (const path of [`/images/${id}`, '/images/not-an-id', `/images/${randomUUID()}`])
			expect(await call(path, { cookie })).toMatchObject({
				status: 404,
				body: error('NOT_FOUND', 'This photo does not exist.')
			});
	});
});

describe('NFR-SEC-03: the listing and photo routes refuse a caller without a session', () => {
	it('answers UNAUTHENTICATED on every route', async () => {
		const id = randomUUID();
		const before = stored();
		const routes: [string, string][] = [
			['GET', '/listings'],
			['POST', '/listings'],
			['GET', `/listings/${id}`],
			['PATCH', `/listings/${id}`],
			['DELETE', `/listings/${id}`],
			['POST', `/listings/${id}/complete-external`],
			['POST', '/uploads/images'],
			['GET', `/images/${id}`]
		];
		const photo = form('file', 'lamp.png', 'image/png', await png());
		for (const [method, path] of routes)
			expect(
				await call(path, { method, ...(method === 'POST' ? { body: photo } : {}) }),
				`${method} ${path}`
			).toMatchObject({
				status: 401,
				body: error('UNAUTHENTICATED', 'Sign in to continue.')
			});
		expect(stored()).toEqual(before);
	});
});

describe('FR-LIST-08: an incomplete listing is refused before anything is stored', () => {
	it('answers the summary and a message per field', async () => {
		const before = fakes.database.listing.rows.length;
		for (const [method, path] of [
			['POST', '/listings'],
			['PATCH', `/listings/${randomUUID()}`]
		] as const) {
			const response = await call(path, {
				method,
				cookie: await cookieFor(kim),
				json: { title: ' ', exchangeType: 'SALE', price: 0, images: [] }
			});
			expect(response).toMatchObject({
				status: 400,
				body: error(
					'VALIDATION',
					'Some details are missing or invalid. The listing was not published.',
					{
						fieldErrors: {
							title: 'Add a title.',
							category: 'Choose a category.',
							description: 'Describe the item.',
							condition: 'Choose a condition.',
							images: 'Add at least one photo.'
						}
					}
				)
			});
		}
		expect(fakes.database.listing.rows).toHaveLength(before);
	});
});

describe('FR-DISC-04: the browse page reads a sorted result page by page with a cursor', () => {
	beforeAll(() => {
		for (const title of ['Desk lamp', 'Bookshelf'])
			fakes.database.listing.insert({
				ownerId: kim.id,
				title,
				category: 'FURNITURE',
				description: 'Used on campus.',
				condition: 'USED',
				exchangeType: 'SALE',
				price: 5_000,
				sortPrice: 5_000
			});
	});

	it('answers { data, page: { nextCursor } }', async () => {
		const cookie = await cookieFor(lee);
		const first = await call('/listings?limit=1&sort=priceAsc', { cookie });

		expect(first.status).toBe(200);
		const body = first.body as { data: unknown[]; page: { nextCursor: string | null } };
		expect(body.data).toHaveLength(1);
		expect(body.data[0]).toMatchObject({ owner: { id: kim.id, displayName: 'Kim Seller' } });
		const next = await call(
			`/listings?limit=1&sort=priceAsc&cursor=${encodeURIComponent(body.page.nextCursor!)}`,
			{ cookie }
		);
		expect((next.body as { page: { nextCursor: string | null } }).page.nextCursor).toBeNull();
	});

	it('answers a bad filter with its message only', async () => {
		expect(await call('/listings?sort=oldest', { cookie: await cookieFor(lee) })).toMatchObject({
			status: 400,
			body: { error: { code: 'VALIDATION', message: 'Choose a valid sort order.' } }
		});
	});
});

describe('SDD 5.3.3: a listing is read with its version as the ETag', () => {
	it('sends the version in ETag and answers NOT_FOUND for a malformed id', async () => {
		const listing = fakes.database.listing.insert({
			ownerId: kim.id,
			title: 'Chair',
			category: 'FURNITURE',
			description: 'Sturdy.',
			condition: 'USED',
			exchangeType: 'GIVEAWAY',
			version: 4
		});
		const cookie = await cookieFor(lee);

		const response = await call(`/listings/${listing.id}`, { cookie });
		expect(response.status).toBe(200);
		expect(response.headers.get('etag')).toBe('"4"');
		expect(response.body).toMatchObject({
			data: { id: listing.id, status: 'AVAILABLE', version: 4 }
		});

		expect(await call('/listings/not-an-id', { cookie })).toMatchObject({
			status: 404,
			body: error('NOT_FOUND', 'This listing does not exist.')
		});
	});
});
