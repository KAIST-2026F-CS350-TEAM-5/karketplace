import { Injectable } from '@nestjs/common';
import type { AuditAction } from '../../common/audit/audit-log.service.js';
import {
	decodeCursor,
	keysetOrderBy,
	keysetWhere,
	toPage,
	type Page,
	type SortKey
} from '../../common/persistence/pagination.js';
import { PrismaRepository } from '../../common/persistence/prisma-repository.js';
import type { Prisma } from '../../generated/prisma/client.js';
import {
	ReviewRepository,
	type NewReview,
	type RatingTotals,
	type ReviewRecord,
	type ReviewWithTitle
} from './review.repository.js';

const REVIEW_SUBMITTED = 'review.submitted' satisfies AuditAction;

/** Newest first (matches the `revieweeId, createdAt desc, id` index). */
const NEWEST: readonly SortKey[] = [
	{ field: 'createdAt', direction: 'desc', type: 'date' },
	{ field: 'id', direction: 'asc', type: 'uuid' }
];

/** The reviewed listing's title, through the transaction, in the same query. */
const WITH_TITLE = {
	transaction: { select: { listing: { select: { title: true } } } }
} as const satisfies Prisma.ReviewInclude;

type Loaded = Prisma.ReviewGetPayload<{ include: typeof WITH_TITLE }>;

function withTitle(row: Loaded): ReviewWithTitle {
	const { transaction, ...review } = row;
	return { ...review, listingTitle: transaction.listing.title };
}

@Injectable()
export class PrismaReviewRepository extends PrismaRepository implements ReviewRepository {
	findLive(id: string): Promise<ReviewRecord | null> {
		return this.db.review.findFirst({ where: { id, deletedAt: null } });
	}

	async findWithTitle(id: string): Promise<ReviewWithTitle | null> {
		const row = await this.db.review.findUnique({ where: { id }, include: WITH_TITLE });
		return row ? withTitle(row) : null;
	}

	create(input: NewReview): Promise<ReviewRecord> {
		return this.db.review.create({ data: input });
	}

	async softDelete(id: string, at: Date): Promise<void> {
		await this.db.review.updateMany({ where: { id, deletedAt: null }, data: { deletedAt: at } });
	}

	async pageForReviewee(
		revieweeId: string,
		limit: number,
		cursor: string | undefined
	): Promise<Page<ReviewWithTitle>> {
		const after = decodeCursor(cursor, NEWEST);
		const rows = await this.db.review.findMany({
			where: {
				AND: [
					{ revieweeId, deletedAt: null },
					keysetWhere(NEWEST, after) as Prisma.ReviewWhereInput
				]
			},
			orderBy: keysetOrderBy(NEWEST) as Prisma.ReviewOrderByWithRelationInput[],
			include: WITH_TITLE,
			take: limit + 1
		});
		const page = toPage(rows, limit, NEWEST);
		return { items: page.items.map(withTitle), nextCursor: page.nextCursor };
	}

	async findByTransactions(transactionIds: readonly string[]): Promise<ReviewWithTitle[]> {
		if (transactionIds.length === 0) return [];
		const rows = await this.db.review.findMany({
			where: { transactionId: { in: [...new Set(transactionIds)] }, deletedAt: null },
			orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
			include: WITH_TITLE
		});
		return rows.map(withTitle);
	}

	async reviewedBy(reviewerId: string, transactionIds: readonly string[]): Promise<Set<string>> {
		if (transactionIds.length === 0) return new Set();
		const ids = [...new Set(transactionIds)];
		const rows = await this.db.review.findMany({
			where: { reviewerId, transactionId: { in: ids } },
			select: { transactionId: true }
		});
		const reviewed = new Set(rows.map((row) => row.transactionId));
		const missing = ids.filter((id) => !reviewed.has(id));
		if (missing.length === 0) return reviewed;

		// Read receipts after the review rows so a concurrent purge cannot hide both records.
		const receipts = await this.db.auditLog.findMany({
			where: {
				actorId: reviewerId,
				action: REVIEW_SUBMITTED,
				targetType: 'Transaction',
				targetId: { in: missing }
			},
			select: { targetId: true }
		});
		for (const receipt of receipts) {
			if (receipt.targetId !== null) reviewed.add(receipt.targetId);
		}
		return reviewed;
	}

	async ratingTotals(revieweeId: string): Promise<RatingTotals[]> {
		const groups = await this.db.review.groupBy({
			by: ['revieweeRole'],
			where: { revieweeId, deletedAt: null },
			_sum: { rating: true },
			_count: { _all: true }
		});
		return groups.map((g) => ({
			role: g.revieweeRole,
			sum: g._sum.rating ?? 0,
			count: g._count._all
		}));
	}

	async purgeDeletedBefore(before: Date): Promise<number> {
		// Purge the content and retain only the reviewer and transaction identifiers atomically.
		return this.db.$executeRaw`
			WITH purged AS (
				DELETE FROM "Review" WHERE "deletedAt" < ${before}
				RETURNING "transactionId", "reviewerId", "createdAt"
			)
			INSERT INTO "AuditLog" (id, "action", "actorId", "targetType", "targetId", "occurredAt")
			SELECT gen_random_uuid(), ${REVIEW_SUBMITTED}, "reviewerId", 'Transaction',
				"transactionId"::text, "createdAt"
			FROM purged`;
	}
}
