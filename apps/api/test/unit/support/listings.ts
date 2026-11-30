/**
 * The images and listings services as the app wires them, with their Prisma adapters running over
 * `MemoryDatabase` (the three tables they touch as `MemoryTable`s, see `memory-table.ts`), an
 * in-memory object store, the real sharp transcoder and the account fakes of `accounts.ts`.
 * `startListings` adds `@Transactional()` over the memory database, which rolls its tables back
 * when the method throws.
 */
import { randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import type { DynamicModule, INestApplicationContext, Provider, Type } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { ClsPluginTransactional, TransactionHost } from '@nestjs-cls/transactional';
import { TransactionalAdapterPrisma } from '@nestjs-cls/transactional-adapter-prisma';
import { ClsModule } from 'nestjs-cls';
import { AuditLogService } from '../../../src/common/audit/audit-log.service.js';
import type { Principal } from '../../../src/common/auth/auth.decorators.js';
import { AppError } from '../../../src/common/errors/app-error.js';
import type { DomainEvent } from '../../../src/common/events/domain-events.js';
import { EventBus } from '../../../src/common/events/event-bus.js';
import { APP_CONFIG } from '../../../src/config/config.schema.js';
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
import type { UserRecord } from '../../../src/modules/users/user.repository.js';
import { accountFakes, accountProviders, type AccountFakes } from './accounts.js';
import { testConfig } from './http-app.js';
import { MemoryTable, type Row } from './memory-table.js';

/* ------------------------------------------------------------------ the tables */

export type AuditRow = Row & { action: string; actorId: string | null; targetId: string | null };

/**
 * Stands in for `PrismaService`: the `listing`, `listingImage` and `auditLog` tables. A
 * `$transaction` that throws puts every table back as it was, as a rolled-back transaction does.
 */
export class MemoryDatabase {
	readonly listing = new MemoryTable<ListingRecord>(() => {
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
	});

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

	readonly auditLog = new MemoryTable<AuditRow>(
		() => ({
			id: randomUUID(),
			requestId: null,
			metadata: null,
			createdAt: new Date()
		}),
		{ json: ['metadata'] }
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

	async $transaction<R>(fn: (tx: unknown) => Promise<R>): Promise<R> {
		const tables: { rows: Row[] }[] = [this.listing, this.listingImage, this.auditLog];
		const before = tables.map((table) => structuredClone(table.rows));
		try {
			return await fn(this);
		} catch (error) {
			tables.forEach((table, i) => (table.rows = before[i]!));
			throw error;
		}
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

/** A `TransactionHost` whose client is always `database` (for adapters used without CLS). */
export function memoryTransactionHost(database: MemoryDatabase): TransactionHost<never> {
	return { tx: database } as unknown as TransactionHost<never>;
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

export interface Listings extends ListingFakes {
	/** Every domain event delivered (after commit), in order. */
	events: DomainEvent[];
	get<T>(token: Type<T> | (abstract new (...args: never[]) => T)): T;
	close(): Promise<void>;
}

/** A Nest application context with the listing and image services over the memory database. */
export async function startListings(): Promise<Listings> {
	const fakes = listingFakes();
	const databaseModule: DynamicModule = {
		module: class MemoryDatabaseModule {},
		providers: [{ provide: MemoryDatabase, useValue: fakes.database }],
		exports: [MemoryDatabase]
	};
	const root: DynamicModule = {
		module: class ListingsTestModule {},
		imports: [
			ClsModule.forRoot({
				global: true,
				plugins: [
					new ClsPluginTransactional({
						imports: [databaseModule],
						adapter: new TransactionalAdapterPrisma({ prismaInjectionToken: MemoryDatabase })
					})
				]
			})
		],
		providers: [
			{ provide: APP_CONFIG, useValue: testConfig() },
			EventBus,
			AuditLogService,
			...listingProviders(fakes)
		]
	};
	const app: INestApplicationContext = await NestFactory.createApplicationContext(root, {
		logger: false
	});
	const events: DomainEvent[] = [];
	app.get(EventBus).subscribeAll((event) => {
		events.push(event);
	});
	return {
		...fakes,
		events,
		get: (token) => app.get(token as Type),
		close: () => app.close()
	};
}

/** The principal the auth guard builds for `user`. */
export function principalOf(user: UserRecord): Principal {
	return {
		id: user.id,
		role: user.role,
		displayName: user.displayName,
		isAdmin: user.role === 'ADMIN'
	};
}

/** What a call answers when it fails with an `AppError`; anything else fails the test. */
export async function failure(promise: Promise<unknown>) {
	const error = await promise.then(
		() => null,
		(e: unknown) => e
	);
	if (!(error instanceof AppError)) throw new Error(`Expected an AppError, got ${String(error)}`);
	return { code: error.code, message: error.message, fieldErrors: error.fieldErrors };
}
