import { Injectable } from '@nestjs/common';
import { REPORT_STATUSES, type ReportStatus, type ReportTargetType } from '@karketplace/contracts';
import { validation } from '../../common/errors/app-error.js';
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
	ModerationActionRepository,
	ReportRepository,
	RestrictionWriteRepository,
	type ModerationActionRecord,
	type NewModerationAction,
	type NewReport,
	type NewRestriction,
	type ReportRecord,
	type ReportResolution,
	type RestrictionRecord
} from './moderation.repository.js';

/** Matches the index `(status, createdAt desc, id)`; enum order puts OPEN before RESOLVED. */
const REPORT_ORDER = [
	{ field: 'status', direction: 'asc' },
	{ field: 'createdAt', direction: 'desc', type: 'date' },
	{ field: 'id', direction: 'asc', type: 'uuid' }
] as const satisfies SortKey[];

/** The part of the order inside one status (Prisma has no `gt` on enums). */
const WITHIN_STATUS = REPORT_ORDER.slice(1);

function targetColumn(targetType: ReportTargetType) {
	switch (targetType) {
		case 'LISTING':
			return 'targetListingId' as const;
		case 'REQUEST':
			return 'targetRequestId' as const;
		case 'USER':
			return 'targetUserId' as const;
	}
}

@Injectable()
export class PrismaReportRepository extends PrismaRepository implements ReportRepository {
	create(input: NewReport): Promise<ReportRecord> {
		return this.db.report.create({
			data: {
				reporterId: input.reporterId,
				targetType: input.targetType,
				[targetColumn(input.targetType)]: input.targetId,
				targetOwnerId: input.targetOwnerId,
				reason: input.reason,
				details: input.details
			}
		});
	}

	findById(id: string): Promise<ReportRecord | null> {
		return this.db.report.findUnique({ where: { id } });
	}

	async lockById(id: string): Promise<ReportRecord | null> {
		const locked = await this.db.$queryRaw<{ id: string }[]>`
			SELECT id FROM "Report" WHERE id = ${id}::uuid FOR UPDATE`;
		if (locked.length === 0) return null;
		return this.db.report.findUnique({ where: { id } });
	}

	async hasOpenReport(
		reporterId: string,
		targetType: ReportTargetType,
		targetId: string
	): Promise<boolean> {
		const found = await this.db.report.findFirst({
			where: { reporterId, status: 'OPEN', [targetColumn(targetType)]: targetId },
			select: { id: true }
		});
		return found !== null;
	}

	async page(
		status: ReportStatus | undefined,
		limit: number,
		cursor: string | undefined
	): Promise<Page<ReportRecord>> {
		const after = decodeCursor(cursor, REPORT_ORDER);
		let where: Prisma.ReportWhereInput = status ? { status } : {};
		if (after) {
			const afterStatus = after[0] as ReportStatus;
			if (!REPORT_STATUSES.includes(afterStatus) || (status && status !== afterStatus)) {
				throw validation('This page link is not valid.');
			}
			const sameStatus = {
				AND: [{ status: afterStatus }, keysetWhere(WITHIN_STATUS, after.slice(1))]
			};
			// Statuses after the cursor's one in the enum order.
			const later = REPORT_STATUSES.slice(REPORT_STATUSES.indexOf(afterStatus) + 1).filter(
				(s) => !status || s === status
			);
			where = {
				AND: [where, { OR: [sameStatus, ...(later.length ? [{ status: { in: later } }] : [])] }]
			};
		}
		const rows = await this.db.report.findMany({
			where,
			orderBy: keysetOrderBy(REPORT_ORDER),
			take: limit + 1
		});
		return toPage(rows, limit, REPORT_ORDER);
	}

	resolve(id: string, resolution: ReportResolution): Promise<ReportRecord> {
		return this.db.report.update({
			where: { id },
			data: {
				status: 'RESOLVED',
				resolvedById: resolution.resolvedById,
				resolvedAt: resolution.resolvedAt,
				resolutionNote: resolution.resolutionNote
			}
		});
	}
}

@Injectable()
export class PrismaModerationActionRepository
	extends PrismaRepository
	implements ModerationActionRepository
{
	create(input: NewModerationAction): Promise<ModerationActionRecord> {
		return this.db.moderationAction.create({ data: input });
	}

	countForReport(reportId: string): Promise<number> {
		return this.db.moderationAction.count({ where: { reportId } });
	}

	findByReports(reportIds: readonly string[]): Promise<ModerationActionRecord[]> {
		if (reportIds.length === 0) return Promise.resolve([]);
		return this.db.moderationAction.findMany({
			where: { reportId: { in: [...new Set(reportIds)] } },
			orderBy: [{ createdAt: 'asc' }, { id: 'asc' }]
		});
	}
}

@Injectable()
export class PrismaRestrictionWriteRepository
	extends PrismaRepository
	implements RestrictionWriteRepository
{
	create(input: NewRestriction): Promise<RestrictionRecord> {
		return this.db.userRestriction.create({ data: input });
	}

	async lockById(id: string): Promise<RestrictionRecord | null> {
		const locked = await this.db.$queryRaw<{ id: string }[]>`
			SELECT id FROM "UserRestriction" WHERE id = ${id}::uuid FOR UPDATE`;
		if (locked.length === 0) return null;
		return this.db.userRestriction.findUnique({ where: { id } });
	}

	async revoke(id: string, revokedById: string, at: Date): Promise<RestrictionRecord | null> {
		const { count } = await this.db.userRestriction.updateMany({
			where: { id, revokedAt: null },
			data: { revokedAt: at, revokedById }
		});
		if (count === 0) return null;
		return this.db.userRestriction.findUnique({ where: { id } });
	}

	findByUsers(userIds: readonly string[]): Promise<RestrictionRecord[]> {
		if (userIds.length === 0) return Promise.resolve([]);
		return this.db.userRestriction.findMany({
			where: { userId: { in: [...new Set(userIds)] } },
			orderBy: [{ startsAt: 'desc' }, { id: 'asc' }]
		});
	}
}
