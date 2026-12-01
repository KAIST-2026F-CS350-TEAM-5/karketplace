import { Injectable, Logger } from '@nestjs/common';
import { PrismaRepository } from '../../common/persistence/prisma-repository.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { ObjectStorage } from '../../infrastructure/storage/object-storage.port.js';

const BATCH = 500;
const MAX_AGE_MS = 24 * 60 * 60 * 1000;

interface StaleImage {
	id: string;
	objectKey: string;
}

export abstract class StaleImageRepository {
	abstract findStale(before: Date, afterId: string | undefined, limit: number): Promise<string[]>;
	abstract claimStale(before: Date, ids: readonly string[]): Promise<StaleImage[]>;
	abstract deleteClaimed(ids: readonly string[]): Promise<number>;
}

function staleBefore(before: Date): Prisma.ListingImageWhereInput {
	return {
		listingId: null,
		OR: [{ detachedAt: null, createdAt: { lte: before } }, { detachedAt: { lte: before } }]
	};
}

@Injectable()
export class PrismaStaleImageRepository extends PrismaRepository implements StaleImageRepository {
	async findStale(before: Date, afterId: string | undefined, limit: number): Promise<string[]> {
		const rows = await this.db.listingImage.findMany({
			where: { ...staleBefore(before), ...(afterId ? { id: { gt: afterId } } : {}) },
			select: { id: true },
			orderBy: { id: 'asc' },
			take: limit
		});
		return rows.map(({ id }) => id);
	}

	/** Recheck attachment atomically. A claimed upload cannot be attached while cleanup runs. */
	claimStale(before: Date, ids: readonly string[]): Promise<StaleImage[]> {
		return this.db.listingImage.updateManyAndReturn({
			where: { ...staleBefore(before), id: { in: [...ids] } },
			data: { detachedAt: before },
			select: { id: true, objectKey: true }
		});
	}

	async deleteClaimed(ids: readonly string[]): Promise<number> {
		if (ids.length === 0) return 0;
		const { count } = await this.db.listingImage.deleteMany({
			where: { id: { in: [...ids] }, listingId: null, detachedAt: { not: null } }
		});
		return count;
	}
}

export interface ImageCleanupResult {
	rowsDeleted: number;
	objectsDeleted: number;
	objectsFailed: number;
}

@Injectable()
export class ImageCleanupService {
	private readonly logger = new Logger('ImageCleanup');

	constructor(
		private readonly images: StaleImageRepository,
		private readonly storage: ObjectStorage
	) {}

	async run(now: Date = new Date()): Promise<ImageCleanupResult> {
		const before = new Date(now.getTime() - MAX_AGE_MS);
		const result: ImageCleanupResult = { rowsDeleted: 0, objectsDeleted: 0, objectsFailed: 0 };
		let afterId: string | undefined;
		for (;;) {
			const ids = await this.images.findStale(before, afterId, BATCH);
			if (ids.length === 0) break;
			afterId = ids.at(-1);
			const claimed = await this.images.claimStale(before, ids);
			if (claimed.length === 0) continue;

			// Keep the row for any failed object so the next run can retry the same key.
			const failed = new Set(
				await this.storage.deleteMany(claimed.map((image) => image.objectKey))
			);
			const deleted = claimed.filter((image) => !failed.has(image.objectKey));
			result.rowsDeleted += await this.images.deleteClaimed(deleted.map((image) => image.id));
			result.objectsDeleted += deleted.length;
			result.objectsFailed += claimed.length - deleted.length;
		}
		if (result.objectsFailed) this.logger.warn(`${result.objectsFailed} images will be retried`);
		return result;
	}
}
