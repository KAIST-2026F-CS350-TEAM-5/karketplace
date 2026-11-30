import { Injectable } from '@nestjs/common';
import { PrismaRepository } from '../../common/persistence/prisma-repository.js';
import {
	ImageRepository,
	type AttachChange,
	type ImageRecord,
	type ImageWithListing,
	type NewImage
} from './image.repository.js';

@Injectable()
export class PrismaImageRepository extends PrismaRepository implements ImageRepository {
	create(input: NewImage): Promise<ImageRecord> {
		return this.db.listingImage.create({ data: input });
	}

	findWithListing(id: string): Promise<ImageWithListing | null> {
		return this.db.listingImage.findUnique({
			where: { id },
			include: { listing: { select: { ownerId: true, status: true } } }
		});
	}

	findManyByIds(ids: readonly string[]): Promise<ImageRecord[]> {
		if (ids.length === 0) return Promise.resolve([]);
		return this.db.listingImage.findMany({ where: { id: { in: [...new Set(ids)] } } });
	}

	findAttached(listingIds: readonly string[]): Promise<ImageRecord[]> {
		if (listingIds.length === 0) return Promise.resolve([]);
		return this.db.listingImage.findMany({
			where: { listingId: { in: [...new Set(listingIds)] } },
			orderBy: [{ listingId: 'asc' }, { position: 'asc' }]
		});
	}

	async detachAllExcept(listingId: string, keepIds: readonly string[], at: Date): Promise<number> {
		const result = await this.db.listingImage.updateMany({
			where: { listingId, id: { notIn: [...keepIds] } },
			data: { listingId: null, detachedAt: at }
		});
		return result.count;
	}

	async attach(
		id: string,
		listingId: string,
		ownerId: string,
		change: AttachChange
	): Promise<boolean> {
		const result = await this.db.listingImage.updateMany({
			where: {
				id,
				detachedAt: null,
				OR: [{ listingId }, { listingId: null, uploaderId: ownerId }]
			},
			data: {
				listingId,
				position: change.position,
				alt: change.alt,
				...(change.attachedAt ? { attachedAt: change.attachedAt } : {})
			}
		});
		return result.count === 1;
	}
}
