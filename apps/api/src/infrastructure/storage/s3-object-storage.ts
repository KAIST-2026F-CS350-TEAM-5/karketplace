import {
	Inject,
	Injectable,
	Logger,
	type OnApplicationBootstrap,
	type OnModuleDestroy
} from '@nestjs/common';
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
import type { Readable } from 'node:stream';
import { setTimeout as sleep } from 'node:timers/promises';
import { APP_CONFIG, type AppConfig } from '../../config/config.schema.js';
import { ObjectStorage, StorageWriteError, type StoredObject } from './object-storage.port.js';

/**
 * S3 adapter for RustFS. Path-style addressing is required (RustFS without
 * `RUSTFS_SERVER_DOMAINS`); region `us-east-1` is RustFS's default.
 */
@Injectable()
export class S3ObjectStorage
	extends ObjectStorage
	implements OnApplicationBootstrap, OnModuleDestroy
{
	private readonly logger = new Logger('ObjectStorage');
	private readonly client: S3Client;
	private readonly bucket: string;
	private bucketReady = false;

	constructor(@Inject(APP_CONFIG) config: AppConfig) {
		super();
		this.bucket = config.s3.bucket;
		this.client = new S3Client({
			endpoint: config.s3.endpoint,
			region: config.s3.region,
			forcePathStyle: true,
			credentials: { accessKeyId: config.s3.accessKey, secretAccessKey: config.s3.secretKey },
			// SDK defaults since 3.729; RustFS 1.0.5 accepts them (a put, get and delete round trip
			// passes). Switch both to 'WHEN_REQUIRED' if a RustFS upgrade rejects checksums.
			requestChecksumCalculation: 'WHEN_SUPPORTED',
			responseChecksumValidation: 'WHEN_SUPPORTED',
			maxAttempts: 3
		});
	}

	async onApplicationBootstrap(): Promise<void> {
		// Do not block start-up for long: health shows storage as down until this succeeds.
		for (let attempt = 1; attempt <= 5; attempt++) {
			try {
				await this.ensureBucket();
				return;
			} catch (error) {
				this.logger.warn(`Bucket check failed (attempt ${attempt}/5): ${describe(error)}`);
				await sleep(attempt * 500);
			}
		}
		this.logger.error(
			`Bucket "${this.bucket}" is not available; will retry on the next health check`
		);
	}

	onModuleDestroy(): void {
		this.client.destroy();
	}

	async ensureBucket(): Promise<void> {
		try {
			await this.client.send(new HeadBucketCommand({ Bucket: this.bucket }));
		} catch (error) {
			if (statusOf(error) !== 404) throw error;
			try {
				await this.client.send(new CreateBucketCommand({ Bucket: this.bucket }));
				this.logger.log(`Created bucket "${this.bucket}"`);
			} catch (createError) {
				const name = (createError as Error).name;
				if (name !== 'BucketAlreadyOwnedByYou' && name !== 'BucketAlreadyExists') throw createError;
			}
		}
		this.bucketReady = true;
	}

	async put(key: string, body: Buffer, contentType: string): Promise<void> {
		try {
			await this.client.send(
				new PutObjectCommand({
					Bucket: this.bucket,
					Key: key,
					Body: body,
					ContentType: contentType
				})
			);
		} catch (error) {
			throw new StorageWriteError(error);
		}
	}

	async get(key: string): Promise<StoredObject | null> {
		try {
			const result = await this.client.send(
				new GetObjectCommand({ Bucket: this.bucket, Key: key })
			);
			if (!result.Body) return null;
			return {
				body: result.Body as Readable,
				contentType: result.ContentType ?? 'application/octet-stream',
				contentLength: result.ContentLength,
				etag: result.ETag
			};
		} catch (error) {
			if (error instanceof NoSuchKey || statusOf(error) === 404) return null;
			throw error;
		}
	}

	async delete(key: string): Promise<void> {
		await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }));
	}

	async deleteMany(keys: readonly string[]): Promise<string[]> {
		const failed: string[] = [];
		for (let start = 0; start < keys.length; start += 1000) {
			const batch = keys.slice(start, start + 1000);
			const result = await this.client.send(
				new DeleteObjectsCommand({
					Bucket: this.bucket,
					Delete: { Objects: batch.map((Key) => ({ Key })), Quiet: true }
				})
			);
			for (const error of result.Errors ?? []) {
				if (error.Key && error.Code !== 'NoSuchKey') failed.push(error.Key);
			}
		}
		return failed;
	}

	async ping(): Promise<void> {
		if (!this.bucketReady) {
			await this.ensureBucket();
			return;
		}
		await this.client.send(new HeadBucketCommand({ Bucket: this.bucket }));
	}
}

function statusOf(error: unknown): number | undefined {
	if (error instanceof S3ServiceException) return error.$metadata.httpStatusCode;
	return (error as { $metadata?: { httpStatusCode?: number } })?.$metadata?.httpStatusCode;
}

function describe(error: unknown): string {
	return error instanceof Error ? `${error.name}: ${error.message}` : String(error);
}
