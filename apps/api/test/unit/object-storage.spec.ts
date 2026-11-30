/**
 * The S3 adapter of ObjectStorage (SDD 5.8.1), with `S3Client.send` stubbed: which
 * commands it sends and how it reads the store's answers. No object store is contacted.
 */
import {
	CreateBucketCommand,
	DeleteObjectCommand,
	DeleteObjectsCommand,
	GetObjectCommand,
	HeadBucketCommand,
	NoSuchKey,
	PutObjectCommand,
	S3Client,
	S3ServiceException
} from '@aws-sdk/client-s3';
import { Readable } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { StorageWriteError } from '../../src/infrastructure/storage/object-storage.port.js';
import { S3ObjectStorage } from '../../src/infrastructure/storage/s3-object-storage.js';
import { testConfig } from './support/http-app.js';

const BUCKET = 'karketplace-images';

/** An error as the SDK raises it for an HTTP status. */
function s3Error(name: string, status: number): S3ServiceException {
	return new S3ServiceException({
		name,
		$fault: status >= 500 ? 'server' : 'client',
		$metadata: { httpStatusCode: status },
		message: name
	});
}

let send: MockInstance;
let storage: S3ObjectStorage;

/** The commands sent so far, by class and input. */
function sent(): { command: string; input: Record<string, unknown> }[] {
	return send.mock.calls.map(([command]) => ({
		command: (command as object).constructor.name,
		input: (command as { input: Record<string, unknown> }).input
	}));
}

beforeEach(() => {
	send = vi.spyOn(S3Client.prototype, 'send');
	storage = new S3ObjectStorage(testConfig());
});

afterEach(() => {
	storage.onModuleDestroy();
	vi.restoreAllMocks();
});

describe('NFR-QUAL-07: the photo bucket exists before uploads arrive', () => {
	it('keeps an existing bucket', async () => {
		send.mockResolvedValue({});

		await storage.ensureBucket();

		expect(sent()).toEqual([{ command: 'HeadBucketCommand', input: { Bucket: BUCKET } }]);
	});

	it('creates the bucket when the store answers 404', async () => {
		send.mockRejectedValueOnce(s3Error('NotFound', 404)).mockResolvedValueOnce({});

		await storage.ensureBucket();

		expect(sent().map((c) => c.command)).toEqual(['HeadBucketCommand', 'CreateBucketCommand']);
		expect(send.mock.calls[1]![0]).toBeInstanceOf(CreateBucketCommand);
	});

	it.each(['BucketAlreadyOwnedByYou', 'BucketAlreadyExists'])(
		'accepts %s from a replica that created it first',
		async (name) => {
			send
				.mockRejectedValueOnce(s3Error('NotFound', 404))
				.mockRejectedValueOnce(s3Error(name, 409));

			await expect(storage.ensureBucket()).resolves.toBeUndefined();
		}
	);

	it('fails on any other answer and creates nothing', async () => {
		send.mockRejectedValueOnce(s3Error('Forbidden', 403));

		await expect(storage.ensureBucket()).rejects.toThrow('Forbidden');
		expect(sent().map((c) => c.command)).toEqual(['HeadBucketCommand']);
	});

	it('lets the health check retry the bucket until it is ready, then only check it', async () => {
		send
			.mockRejectedValueOnce(s3Error('ServiceUnavailable', 503))
			.mockRejectedValueOnce(s3Error('NotFound', 404))
			.mockResolvedValue({});

		await expect(storage.ping()).rejects.toThrow('ServiceUnavailable');
		await storage.ping();
		await storage.ping();

		expect(sent().map((c) => c.command)).toEqual([
			'HeadBucketCommand',
			'HeadBucketCommand',
			'CreateBucketCommand',
			'HeadBucketCommand'
		]);
	});
});

describe('FR-LIST-02: photos are written to and read from the private bucket', () => {
	it('stores the bytes under the key with their content type', async () => {
		send.mockResolvedValue({});
		const bytes = Buffer.from('webp');

		await storage.put('images/a.webp', bytes, 'image/webp');

		expect(send.mock.calls[0]![0]).toBeInstanceOf(PutObjectCommand);
		expect(sent()[0]!.input).toEqual({
			Bucket: BUCKET,
			Key: 'images/a.webp',
			Body: bytes,
			ContentType: 'image/webp'
		});
	});

	it('reports a refused write as StorageWriteError with the cause', async () => {
		const refusal = s3Error('InsufficientStorage', 507);
		send.mockRejectedValue(refusal);

		const error = await storage
			.put('images/a.webp', Buffer.from('x'), 'image/webp')
			.catch((e: unknown) => e);

		expect(error).toBeInstanceOf(StorageWriteError);
		expect((error as StorageWriteError).cause).toBe(refusal);
	});

	it('returns the stream, content type, length and ETag of a stored object', async () => {
		const body = Readable.from([Buffer.from('webp')]);
		send.mockResolvedValue({
			Body: body,
			ContentType: 'image/webp',
			ContentLength: 4,
			ETag: '"abc"'
		});

		expect(await storage.get('images/a.webp')).toEqual({
			body,
			contentType: 'image/webp',
			contentLength: 4,
			etag: '"abc"'
		});
		expect(send.mock.calls[0]![0]).toBeInstanceOf(GetObjectCommand);
		expect(sent()[0]!.input).toEqual({ Bucket: BUCKET, Key: 'images/a.webp' });
	});

	it('falls back to a generic content type when the store sends none', async () => {
		send.mockResolvedValue({ Body: Readable.from([]) });

		expect(await storage.get('images/a.webp')).toMatchObject({
			contentType: 'application/octet-stream',
			contentLength: undefined
		});
	});

	it('answers null for a missing object, however the store reports it', async () => {
		send
			.mockRejectedValueOnce(new NoSuchKey({ message: 'missing', $metadata: {} }))
			.mockRejectedValueOnce(s3Error('NotFound', 404))
			.mockResolvedValueOnce({});

		expect(await storage.get('images/gone.webp')).toBeNull();
		expect(await storage.get('images/gone.webp')).toBeNull();
		expect(await storage.get('images/empty.webp')).toBeNull();
	});

	it('passes on any other read failure', async () => {
		send.mockRejectedValue(s3Error('InternalError', 500));

		await expect(storage.get('images/a.webp')).rejects.toThrow('InternalError');
	});
});

describe('NFR-QUAL-06: photos are deleted through ObjectStorage', () => {
	it('deletes one object by key', async () => {
		send.mockResolvedValue({});

		await storage.delete('images/a.webp');

		expect(send.mock.calls[0]![0]).toBeInstanceOf(DeleteObjectCommand);
		expect(sent()[0]!.input).toEqual({ Bucket: BUCKET, Key: 'images/a.webp' });
	});

	it('deletes many keys in quiet batches of at most 1000', async () => {
		send.mockResolvedValue({});
		const keys = Array.from({ length: 2500 }, (_, i) => `images/${i}.webp`);

		expect(await storage.deleteMany(keys)).toEqual([]);

		expect(send.mock.calls.every(([command]) => command instanceof DeleteObjectsCommand)).toBe(
			true
		);
		const batches = sent().map(
			(c) => c.input['Delete'] as { Objects: { Key: string }[]; Quiet: boolean }
		);
		expect(batches.map((b) => b.Objects.length)).toEqual([1000, 1000, 500]);
		expect(batches.every((b) => b.Quiet)).toBe(true);
		expect(batches.flatMap((b) => b.Objects.map((o) => o.Key))).toEqual(keys);
	});

	it('returns the keys that failed, not those already missing', async () => {
		send.mockResolvedValue({
			Errors: [
				{ Key: 'images/locked.webp', Code: 'AccessDenied' },
				{ Key: 'images/gone.webp', Code: 'NoSuchKey' }
			]
		});

		expect(
			await storage.deleteMany(['images/locked.webp', 'images/gone.webp', 'images/ok.webp'])
		).toEqual(['images/locked.webp']);
	});

	it('sends nothing for an empty list', async () => {
		expect(await storage.deleteMany([])).toEqual([]);
		expect(send).not.toHaveBeenCalled();
	});
});
