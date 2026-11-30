/**
 * Photo uploads: the multer storage engine that bounds what is read into memory, and
 * `ImagesService` (store, refuse, read back) over the memory database and object store.
 */
import { MAX_IMAGE_BYTES } from '@karketplace/contracts';
import { randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import type { Request } from 'express';
import sharp from 'sharp';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Principal } from '../../src/common/auth/auth.decorators.js';
import { AppError } from '../../src/common/errors/app-error.js';
import {
	BoundedMemoryStorage,
	imageUploadOptions,
	type UploadedFileLike
} from '../../src/modules/images/bounded-memory.storage.js';
import { ImagesService } from '../../src/modules/images/images.service.js';
import { ListingsService } from '../../src/modules/listings/listings.service.js';
import { RestrictionPolicy } from '../../src/modules/users/restriction-policy.service.js';
import { startListings, type Listings } from './support/listings.js';
import { failure, principalOf } from './support/memory-app.js';

const MiB = 1024 * 1024;

/** Run the storage engine on a file streamed in `chunks`, as multer would. */
function handle(storage: BoundedMemoryStorage, name: string, chunks: Buffer[]) {
	const stream = Readable.from(chunks);
	let calls = 0;
	const result = new Promise<{ error: unknown; info?: Partial<UploadedFileLike> }>((resolve) => {
		storage._handleFile(
			{} as Request,
			{ originalname: name, mimetype: 'image/png', stream },
			(error, info) => {
				calls += 1;
				resolve({ error, info });
			}
		);
	});
	const ended = new Promise<void>((resolve) => stream.on('end', resolve));
	return { result, ended, calls: () => calls };
}

describe('FR-LIST-09: an upload is read into memory up to 10 MB and no further', () => {
	const storage = imageUploadOptions.storage;

	it('keeps a file of exactly the limit', async () => {
		const chunks = Array.from({ length: 10 }, () => Buffer.alloc(MiB, 1));
		const { result } = handle(storage, 'large.png', chunks);

		const { error, info } = await result;
		expect(error).toBeNull();
		expect(info?.size).toBe(MAX_IMAGE_BYTES);
		expect(info?.buffer?.length).toBe(MAX_IMAGE_BYTES);
	});

	it('refuses a file one byte over the limit with the contract message', async () => {
		const chunks = [...Array.from({ length: 10 }, () => Buffer.alloc(MiB)), Buffer.alloc(1)];
		const { error, info } = await handle(storage, 'big.png', chunks).result;

		expect(error).toMatchObject({
			code: 'VALIDATION',
			message: 'big.png: the file is larger than 10 MB.'
		});
		expect(info).toBeUndefined();
	});

	it('stops reading at the limit, answers once and lets the rest of the file pass', async () => {
		const chunks = [...Array.from({ length: 11 }, () => Buffer.alloc(MiB)), Buffer.alloc(MiB)];
		const upload = handle(storage, 'big.png', chunks);

		const { error, info } = await upload.result;
		expect(error).toBeInstanceOf(AppError);
		expect(error).toMatchObject({
			code: 'VALIDATION',
			message: 'big.png: the file is larger than 10 MB.'
		});
		expect(info).toBeUndefined();
		await upload.ended;
		expect(upload.calls()).toBe(1);
	});

	it('passes a broken stream on as an error', async () => {
		const stream = new Readable({ read() {} });
		const result = new Promise<unknown>((resolve) =>
			new BoundedMemoryStorage(MiB)._handleFile(
				{} as Request,
				{ originalname: 'a.png', mimetype: 'image/png', stream },
				(error) => resolve(error)
			)
		);
		stream.destroy(new Error('connection reset'));
		expect(await result).toMatchObject({ message: 'connection reset' });
	});
});

let app: Listings;
let images: ImagesService;
let kim: Principal;
let lee: Principal;

beforeAll(async () => {
	app = await startListings();
	images = app.get(ImagesService);
	kim = principalOf(app.users.add({ email: 'kim@kaist.ac.kr' }));
	lee = principalOf(app.users.add({ email: 'lee@kaist.ac.kr' }));
});

afterAll(async () => {
	await app.close();
});

beforeEach(() => {
	app.storage.refuseWrites = false;
});

const picture = (width = 40, height = 30) =>
	sharp({ create: { width, height, channels: 3, background: '#c87828' } });

function file(originalname: string, mimetype: string, buffer: Buffer): UploadedFileLike {
	return { originalname, mimetype, buffer, size: buffer.length };
}

/** What is stored, to compare before and after a refused upload. */
const stored = () => ({
	objects: app.storage.objects.size,
	rows: app.database.listingImage.rows.length
});

describe('FR-LIST-09: a JPEG, PNG or WebP photo is stored re-encoded, under a key of its own', () => {
	it('stores each accepted type as WebP and answers its id and URL', async () => {
		const inputs = [
			file('front.jpg', 'image/jpeg', await picture().jpeg().toBuffer()),
			file('back.png', 'image/png', await picture().png().toBuffer()),
			file('side.webp', 'image/webp', await picture().webp().toBuffer())
		];
		for (const input of inputs) {
			const uploaded = await images.upload(kim, input);

			expect(uploaded).toEqual({ id: expect.any(String), url: `/api/v1/images/${uploaded.id}` });
			const row = app.database.listingImage.find({ id: uploaded.id })!;
			expect(row).toMatchObject({
				uploaderId: kim.id,
				listingId: null,
				mimeType: 'image/webp',
				width: 40,
				height: 30
			});
			expect(row.objectKey).toMatch(/^images\/[0-9a-f-]{36}\.webp$/);
			const object = app.storage.objects.get(row.objectKey)!;
			expect(object.contentType).toBe('image/webp');
			expect(row.sizeBytes).toBe(object.body.length);
			expect((await sharp(object.body).metadata()).format).toBe('webp');
		}
	});

	it('trusts the bytes, not the declared type', async () => {
		const uploaded = await images.upload(
			kim,
			file('photo.txt', 'text/plain', await picture().png().toBuffer())
		);
		expect(app.database.listingImage.find({ id: uploaded.id })?.mimeType).toBe('image/webp');
	});

	it('refuses a file that is not a readable photo and stores nothing', async () => {
		const before = stored();
		const text = file('notes.txt', 'text/plain', Buffer.from('lecture notes'));
		const truncated = await picture(64, 64).jpeg().toBuffer();
		const broken = file('photo.jpg', 'image/jpeg', truncated.subarray(0, 40));

		for (const input of [text, broken]) {
			const refused = await failure(images.upload(kim, input));
			expect(refused.code).toBe('VALIDATION');
			expect(refused.message.startsWith(`${input.originalname}: `)).toBe(true);
		}
		expect(stored()).toEqual(before);
	});

	it('asks for a photo when the request carries none', async () => {
		expect(await failure(images.upload(kim, undefined))).toEqual({
			code: 'VALIDATION',
			message: 'Choose a photo to upload.'
		});
	});
});

describe('SDD 5.6.2: a photo that cannot be stored leaves nothing behind', () => {
	it('answers STORAGE_FULL when the object store refuses the write', async () => {
		const before = stored();
		app.storage.refuseWrites = true;

		expect(
			await failure(
				images.upload(kim, file('a.png', 'image/png', await picture().png().toBuffer()))
			)
		).toEqual({ code: 'STORAGE_FULL', message: 'The photo could not be stored. Try again later.' });
		expect(stored()).toEqual(before);
	});

	it('deletes the stored bytes again when the upload cannot be recorded', async () => {
		const before = stored();
		const table = app.database.listingImage;
		const create = table.create.bind(table);
		table.create = () => Promise.reject(new Error('database unavailable'));
		try {
			await expect(
				images.upload(kim, file('a.png', 'image/png', await picture().png().toBuffer()))
			).rejects.toThrow('database unavailable');
		} finally {
			table.create = create;
		}
		expect(stored()).toEqual(before);
	});
});

describe('BR-10: an account restricted from posting cannot upload photos', () => {
	it('answers RESTRICTED and stores nothing', async () => {
		const park = principalOf(app.users.add({ email: 'park@kaist.ac.kr' }));
		app.restrictions.add(park.id, { scope: 'POST_CONTENT', reason: 'Spam' });
		await app.get(RestrictionPolicy).restrictionsChanged(park.id);
		const before = stored();

		expect(
			await failure(
				images.upload(park, file('a.png', 'image/png', await picture().png().toBuffer()))
			)
		).toMatchObject({ code: 'RESTRICTED' });
		expect(stored()).toEqual(before);
	});
});

async function bytes(stream: Readable): Promise<Buffer> {
	const chunks: Buffer[] = [];
	for await (const chunk of stream) chunks.push(chunk as Buffer);
	return Buffer.concat(chunks);
}

describe('SDD 5.4.2: a photo is read at its URL by the students allowed to see it', () => {
	it('gives the uploader the stored bytes with their type and length', async () => {
		const uploaded = await images.upload(
			kim,
			file('a.png', 'image/png', await picture().png().toBuffer())
		);
		const row = app.database.listingImage.find({ id: uploaded.id })!;

		const content = await images.open(uploaded.id, kim);
		expect(content.contentType).toBe('image/webp');
		expect(content.contentLength).toBe(row.sizeBytes);
		expect(await bytes(content.body)).toEqual(app.storage.objects.get(row.objectKey)!.body);
	});

	it('keeps an upload no listing uses from other students, and shows it once a listing does', async () => {
		const uploaded = await images.upload(
			kim,
			file('a.png', 'image/png', await picture().png().toBuffer())
		);
		expect(await failure(images.open(uploaded.id, lee))).toEqual({
			code: 'NOT_FOUND',
			message: 'This photo does not exist.'
		});

		await app.get(ListingsService).create(kim, {
			title: 'Desk lamp',
			category: 'ELECTRONICS',
			description: 'Bright.',
			condition: 'USED',
			exchangeType: 'GIVEAWAY',
			price: null,
			images: [{ id: uploaded.id, alt: '' }]
		});
		expect((await images.open(uploaded.id, lee)).contentType).toBe('image/webp');
	});

	it('answers NOT_FOUND for an unknown photo or one whose bytes are gone', async () => {
		expect(await failure(images.open(randomUUID(), kim))).toMatchObject({ code: 'NOT_FOUND' });

		const uploaded = await images.upload(
			kim,
			file('a.png', 'image/png', await picture().png().toBuffer())
		);
		app.storage.objects.delete(app.database.listingImage.find({ id: uploaded.id })!.objectKey);
		expect(await failure(images.open(uploaded.id, kim))).toEqual({
			code: 'NOT_FOUND',
			message: 'This photo does not exist.'
		});
	});
});
