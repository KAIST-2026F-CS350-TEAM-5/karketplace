import { Injectable } from '@nestjs/common';
import type { ListingSort } from '@karketplace/contracts';
import {
	decodeCursor,
	keysetOrderBy,
	keysetWhere,
	toPage,
	type Page,
	type SortKey
} from '../../common/persistence/pagination.js';
import { escapeLike } from '../../common/persistence/like.js';
import { PrismaRepository } from '../../common/persistence/prisma-repository.js';
import type { Prisma } from '../../generated/prisma/client.js';
import {
	ListingRepository,
	type ListingContent,
	type ListingRecord,
	type ListingSearch,
	type ListingStateChange,
	type NewListing
} from './listing.repository.js';

const BY_ID: SortKey = { field: 'id', direction: 'asc', type: 'uuid' };

/**
 * Keyset orders per sort; each ends in `id` ascending so ties page stably. The sort name scopes
 * the cursor, so a cursor is refused under another sort (two of them share key types).
 */
const ORDERS: Record<ListingSort, readonly SortKey[]> = {
	newest: [{ field: 'createdAt', direction: 'desc', type: 'date' }, BY_ID],
	priceAsc: [{ field: 'sortPrice', direction: 'asc', type: 'int' }, BY_ID],
	priceDesc: [{ field: 'sortPrice', direction: 'desc', type: 'int' }, BY_ID]
};

@Injectable()
export class PrismaListingRepository extends PrismaRepository implements ListingRepository {
	findById(id: string): Promise<ListingRecord | null> {
		return this.db.listing.findUnique({ where: { id } });
	}

	findManyByIds(ids: readonly string[]): Promise<ListingRecord[]> {
		if (ids.length === 0) return Promise.resolve([]);
		return this.db.listing.findMany({ where: { id: { in: [...new Set(ids)] } } });
	}

	findByOwner(ownerId: string): Promise<ListingRecord[]> {
		return this.db.listing.findMany({
			where: { ownerId },
			orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }]
		});
	}

	async search(query: ListingSearch): Promise<Page<ListingRecord>> {
		const order = ORDERS[query.sort];
		const after = decodeCursor(query.cursor, order, query.sort);
		const price: Prisma.IntFilter = {};
		if (query.minPrice !== undefined) price.gte = query.minPrice;
		if (query.maxPrice !== undefined) price.lte = query.maxPrice;
		const filters: Prisma.ListingWhereInput[] = [
			{ status: { in: [...query.statuses] } },
			keysetWhere(order, after) as Prisma.ListingWhereInput
		];
		if (query.q) {
			// ILIKE '%q%', served by the trigram indexes. Prisma does not escape LIKE wildcards.
			const q = escapeLike(query.q);
			filters.push({
				OR: [
					{ title: { contains: q, mode: 'insensitive' } },
					{ description: { contains: q, mode: 'insensitive' } }
				]
			});
		}
		if (query.category) filters.push({ category: query.category });
		if (query.condition) filters.push({ condition: query.condition });
		if (query.exchangeType) filters.push({ exchangeType: query.exchangeType });
		if (Object.keys(price).length > 0) filters.push({ sortPrice: price });

		const rows = await this.db.listing.findMany({
			where: { AND: filters },
			orderBy: keysetOrderBy(order) as Prisma.ListingOrderByWithRelationInput[],
			take: query.limit + 1
		});
		return toPage(rows, query.limit, order, query.sort);
	}

	create(input: NewListing): Promise<ListingRecord> {
		return this.db.listing.create({ data: { ...input, status: 'AVAILABLE', version: 1 } });
	}

	async updateIfVersion(
		id: string,
		version: number,
		change: Partial<ListingContent> & ListingStateChange
	): Promise<ListingRecord | null> {
		const result = await this.db.listing.updateMany({
			where: { id, version },
			data: { ...change, version: { increment: 1 }, updatedAt: new Date() }
		});
		if (result.count !== 1) return null;
		return this.db.listing.findUnique({ where: { id } });
	}
}
