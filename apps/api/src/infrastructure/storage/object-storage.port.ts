/** Private object storage for image bytes (RustFS over the S3 API). Keys are opaque strings. */
import type { Readable } from 'node:stream';

export interface StoredObject {
	body: Readable;
	contentType: string;
	contentLength: number | undefined;
	etag: string | undefined;
}

export abstract class ObjectStorage {
	/** Create the bucket if it does not exist. Called at start-up. */
	abstract ensureBucket(): Promise<void>;
	/** Store bytes. Throws `StorageWriteError` when the store refuses the write. */
	abstract put(key: string, body: Buffer, contentType: string): Promise<void>;
	/** The object's bytes as a stream, or `null` when it does not exist. */
	abstract get(key: string): Promise<StoredObject | null>;
	/** Delete one object; deleting a missing key succeeds. */
	abstract delete(key: string): Promise<void>;
	/** Delete many objects (batches of up to 1000); returns keys that could not be deleted. */
	abstract deleteMany(keys: readonly string[]): Promise<string[]>;
	/** Reachability for the health check (the bucket exists and answers). */
	abstract ping(): Promise<void>;
}

/** The store refused a write (full, unavailable). Map it to STORAGE_FULL. */
export class StorageWriteError extends Error {
	constructor(cause: unknown) {
		super('Object storage refused the write', { cause });
		this.name = 'StorageWriteError';
	}
}
