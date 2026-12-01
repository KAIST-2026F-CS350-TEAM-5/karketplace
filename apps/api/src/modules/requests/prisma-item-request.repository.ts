import { Injectable } from '@nestjs/common';
import { utcDateOf, utcMidnightOf, type IsoDate, type RequestSort } from '@karketplace/contracts';
import {
	decodeCursor,
	keysetOrderBy,
	keysetWhere,
	mapPage,
	toPage,
	type Page,
	type SortKey
} from '../../common/persistence/pagination.js';
import { escapeLike } from '../../common/persistence/like.js';
import { PrismaRepository } from '../../common/persistence/prisma-repository.js';
import type { ItemRequest, Prisma } from '../../generated/prisma/client.js';
import {
	ItemRequestRepository,
	type ActiveRequestQuery,
	type ItemRequestContent,
	type ItemRequestRecord,
	type ItemRequestStateChange,
	type NewItemRequest
} from './item-request.repository.js';

const NEWEST: readonly SortKey[] = [
	{ field: 'createdAt', direction: 'desc', type: 'date' },
	{ field: 'id', direction: 'asc', type: 'uuid' }
];

/**
 * Keyset orders per sort. Nullable leading keys put nulls last; every order ends in createdAt
 * desc, id asc so ties page stably. The sort name scopes the cursor, so a cursor is refused under
 * another sort.
 */
const ORDERS: Record<RequestSort, readonly SortKey[]> = {
	newest: NEWEST,
	deadline: [{ field: 'deadline', direction: 'asc', type: 'date', nulls: 'last' }, ...NEWEST],
	budgetDesc: [{ field: 'maxPrice', direction: 'desc', type: 'int', nulls: 'last' }, ...NEWEST]
};

/** The row with its `DATE` deadline, which Prisma reads as midnight UTC, as the day itself. */
function toRecord(row: ItemRequest): ItemRequestRecord {
	return { ...row, deadline: row.deadline && utcDateOf(row.deadline) };
}

/** A day as the `Date` Prisma writes to a `DATE` column. */
const dateColumn = (day: IsoDate | null): Date | null => (day === null ? null : utcMidnightOf(day));

@Injectable()
export class PrismaItemRequestRepository extends PrismaRepository implements ItemRequestRepository {
	async findById(id: string): Promise<ItemRequestRecord | null> {
		const row = await this.db.itemRequest.findUnique({ where: { id } });
		return row && toRecord(row);
	}

	async findManyByIds(ids: readonly string[]): Promise<ItemRequestRecord[]> {
		if (ids.length === 0) return [];
		const rows = await this.db.itemRequest.findMany({ where: { id: { in: [...new Set(ids)] } } });
		return rows.map(toRecord);
	}

	async findByRequester(requesterId: string): Promise<ItemRequestRecord[]> {
		const rows = await this.db.itemRequest.findMany({
			where: { requesterId },
			orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }]
		});
		return rows.map(toRecord);
	}

	async listActive(query: ActiveRequestQuery): Promise<Page<ItemRequestRecord>> {
		const order = ORDERS[query.sort];
		const after = decodeCursor(query.cursor, order, query.sort);
		const filters: Prisma.ItemRequestWhereInput[] = [
			{ status: 'ACTIVE' },
			{ OR: [{ deadline: null }, { deadline: { gte: utcMidnightOf(query.today) } }] },
			keysetWhere(order, after) as Prisma.ItemRequestWhereInput
		];
		if (query.q) {
			// ILIKE '%q%'. Prisma does not escape LIKE wildcards. A missing title never matches.
			const q = escapeLike(query.q);
			filters.push({
				OR: [
					{ title: { contains: q, mode: 'insensitive' } },
					{ description: { contains: q, mode: 'insensitive' } }
				]
			});
		}
		// Equality on a nullable enum column leaves out rows where it is null.
		if (query.category) filters.push({ category: query.category });
		if (query.desiredCondition) filters.push({ desiredCondition: query.desiredCondition });
		const rows = await this.db.itemRequest.findMany({
			where: { AND: filters },
			orderBy: keysetOrderBy(order) as Prisma.ItemRequestOrderByWithRelationInput[],
			take: query.limit + 1
		});
		// The cursor holds the row's own values, the deadline as the `Date` the column compares.
		return mapPage(toPage(rows, query.limit, order, query.sort), toRecord);
	}

	async create(input: NewItemRequest): Promise<ItemRequestRecord> {
		const data = { ...input, deadline: dateColumn(input.deadline), status: 'ACTIVE' as const };
		return toRecord(await this.db.itemRequest.create({ data }));
	}

	async lockById(id: string): Promise<ItemRequestRecord | null> {
		const locked = await this.db.$queryRaw<{ id: string }[]>`
			SELECT id FROM "ItemRequest" WHERE id = ${id}::uuid FOR UPDATE`;
		if (locked.length === 0) return null;
		return this.findById(id);
	}

	async update(
		id: string,
		change: ItemRequestContent | ItemRequestStateChange
	): Promise<ItemRequestRecord> {
		const data =
			'deadline' in change ? { ...change, deadline: dateColumn(change.deadline) } : change;
		return toRecord(await this.db.itemRequest.update({ where: { id }, data }));
	}

	async closeOverdue(today: IsoDate, change: ItemRequestStateChange): Promise<ItemRequestRecord[]> {
		const rows = await this.db.itemRequest.updateManyAndReturn({
			where: { status: 'ACTIVE', deadline: { lt: utcMidnightOf(today) } },
			data: change
		});
		return rows.map(toRecord);
	}
}
