/**
 * The images and listings services as the app wires them, with their Prisma adapters running over
 * `MemoryDatabase` (the three tables they touch as `MemoryTable`s, see `memory-table.ts`), an
 * in-memory object store, the real sharp transcoder and the account fakes of `accounts.ts`.
 * `startListings` adds `@Transactional()` over the memory database, which rolls its tables back
 * when the method throws (`memory-app.ts`).
 */
import { randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import type { Provider } from '@nestjs/common';
import {
	ObjectStorage,
	StorageWriteError,
	type StoredObject
} from '../../../src/infrastructure/storage/object-storage.port.js';
import { ImageAttachmentsService } from '../../../src/modules/images/image-attachments.service.js';
import type { ImageRecord } from '../../../src/modules/images/image.repository.js';
import { ImageRepository } from '../../../src/modules/images/image.repository.js';
import {
	ImageTranscoder,
	SharpImageTranscoder
} from '../../../src/modules/images/image-transcoder.js';
import { ImagesService } from '../../../src/modules/images/images.service.js';
import { PrismaImageRepository } from '../../../src/modules/images/prisma-image.repository.js';
import { UploadSlots } from '../../../src/modules/images/upload-slots.js';
import { ListingLifecycle } from '../../../src/modules/listings/listing-lifecycle.hooks.js';
import { ListingStateService } from '../../../src/modules/listings/listing-state.service.js';
import {
	ListingRepository,
	type ListingRecord
} from '../../../src/modules/listings/listing.repository.js';
import { ListingsService } from '../../../src/modules/listings/listings.service.js';
import { PrismaListingRepository } from '../../../src/modules/listings/prisma-listing.repository.js';
import { accountFakes, accountProviders, type AccountFakes } from './accounts.js';
import { MemoryPrisma, startMemoryApp, type MemoryApp } from './memory-app.js';
import { MemoryTable } from './memory-table.js';

/* ------------------------------------------------------------------ the tables */

/**
 * Stands in for `PrismaService`: the `listing` and `listingImage` tables, and `auditLog` from
 * `MemoryPrisma`. A `$transaction` that throws puts every table back as it was, as a rolled-back
 * transaction does.
 */
export class MemoryDatabase extends MemoryPrisma {
	readonly listing = new MemoryTable<ListingRecord>(
		() => {
			const now = new Date();
			return {
				id: randomUUID(),
				status: 'AVAILABLE',
				version: 1,
				price: null,
				sortPrice: 0,
				completedExternally: false,
				completedAt: null,
				removedAt: null,
				createdAt: now,
				updatedAt: now
			};
		},
		{ updatedAt: 'updatedAt' }
	);

	readonly listingImage = new MemoryTable<ImageRecord>(
		() => ({
			id: randomUUID(),
			listingId: null,
			alt: '',
			position: 0,
			createdAt: new Date(),
			attachedAt: null,
			detachedAt: null
		}),
		{
			relations: {
				listing: (image) =>
					(image.listingId ? this.listing.find({ id: image.listingId }) : null) ?? null
			}
		}
	);

	/** An upload of `uploaderId` straight in the table, unattached unless `fields` say otherwise. */
	insertUpload(uploaderId: string, fields: Partial<ImageRecord> = {}): ImageRecord {
		return this.listingImage.insert({
			uploaderId,
			objectKey: `images/${randomUUID()}.webp`,
			mimeType: 'image/webp',
			sizeBytes: 100,
			width: 4,
			height: 3,
			...fields
		});
	}
}

/* ------------------------------------------------------------------ object storage in memory */

export class MemoryObjectStorage extends ObjectStorage {
	readonly objects = new Map<string, { body: Buffer; contentType: string }>();
	/** While `true`, writes fail as a full or unavailable store's do. */
	refuseWrites = false;

	async ensureBucket(): Promise<void> {}

	async put(key: string, body: Buffer, contentType: string): Promise<void> {
		if (this.refuseWrites) throw new StorageWriteError(new Error('XMinioStorageFull'));
		this.objects.set(key, { body: Buffer.from(body), contentType });
	}

	async get(key: string): Promise<StoredObject | null> {
		const object = this.objects.get(key);
		if (!object) return null;
		return {
			body: Readable.from([object.body]),
			contentType: object.contentType,
			contentLength: object.body.length,
			etag: undefined
		};
	}

	async delete(key: string): Promise<void> {
		this.objects.delete(key);
	}

	async deleteMany(keys: readonly string[]): Promise<string[]> {
		for (const key of keys) this.objects.delete(key);
		return [];
	}

	async ping(): Promise<void> {}
}

/* ------------------------------------------------------------------ wiring */

export interface ListingFakes extends AccountFakes {
	database: MemoryDatabase;
	storage: MemoryObjectStorage;
}

export function listingFakes(): ListingFakes {
	return { ...accountFakes(), database: new MemoryDatabase(), storage: new MemoryObjectStorage() };
}

/** The images and listings services, as their modules bind them, over `fakes`. */
export function listingProviders(fakes: ListingFakes): Provider[] {
	return [
		...accountProviders(fakes),
		{ provide: ObjectStorage, useValue: fakes.storage },
		{ provide: ImageTranscoder, useClass: SharpImageTranscoder },
		{ provide: ImageRepository, useClass: PrismaImageRepository },
		{ provide: ListingRepository, useClass: PrismaListingRepository },
		ImagesService,
		ImageAttachmentsService,
		UploadSlots,
		ListingsService,
		ListingStateService,
		ListingLifecycle
	];
}

export interface Listings extends ListingFakes, MemoryApp {}

/** A Nest application context with the listing and image services over the memory database. */
export async function startListings(): Promise<Listings> {
	const fakes = listingFakes();
	return { ...fakes, ...(await startMemoryApp(fakes.database, listingProviders(fakes))) };
}
