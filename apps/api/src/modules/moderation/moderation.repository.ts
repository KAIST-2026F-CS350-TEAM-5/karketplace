/**
 * Repository ports of the moderation module: reports, moderation actions and the write side of
 * user restrictions (the users module only reads restrictions, through `RestrictionPolicy`).
 * Writers lock the report row first (`lockById`); nothing else locks reports, so the order
 * report → listing → transaction (content removal) and report → restriction is the same everywhere.
 */
import type {
	ModerationActionType,
	ReportReason,
	ReportStatus,
	ReportTargetType,
	RestrictionScope
} from '@karketplace/contracts';
import type { ModerationAction, Report, UserRestriction } from '../../generated/prisma/client.js';
import type { Page } from '../../common/persistence/pagination.js';

export type ReportRecord = Report;
export type ModerationActionRecord = ModerationAction;
export type RestrictionRecord = UserRestriction;

export interface NewReport {
	reporterId: string;
	targetType: ReportTargetType;
	targetId: string;
	targetOwnerId: string;
	reason: ReportReason;
	details: string | null;
}

export interface ReportResolution {
	resolvedById: string;
	resolvedAt: Date;
	resolutionNote: string;
}

export abstract class ReportRepository {
	abstract create(input: NewReport): Promise<ReportRecord>;
	abstract findById(id: string): Promise<ReportRecord | null>;
	/** `SELECT … FOR UPDATE` for the rest of the caller's transaction, then the row. */
	abstract lockById(id: string): Promise<ReportRecord | null>;
	abstract hasOpenReport(
		reporterId: string,
		targetType: ReportTargetType,
		targetId: string
	): Promise<boolean>;
	/** OPEN before RESOLVED, then `createdAt` desc, `id`; keyset paging. */
	abstract page(
		status: ReportStatus | undefined,
		limit: number,
		cursor: string | undefined
	): Promise<Page<ReportRecord>>;
	abstract resolve(id: string, resolution: ReportResolution): Promise<ReportRecord>;
}

export interface NewModerationAction {
	reportId: string;
	type: ModerationActionType;
	adminId: string;
	note: string;
	restrictionId: string | null;
}

export abstract class ModerationActionRepository {
	abstract create(input: NewModerationAction): Promise<ModerationActionRecord>;
	abstract countForReport(reportId: string): Promise<number>;
	/** Actions of the reports, oldest first per report. */
	abstract findByReports(reportIds: readonly string[]): Promise<ModerationActionRecord[]>;
}

export interface NewRestriction {
	userId: string;
	scope: RestrictionScope;
	reason: string;
	startsAt: Date;
	endsAt: Date | null;
	createdById: string;
	reportId: string;
}

export abstract class RestrictionWriteRepository {
	abstract create(input: NewRestriction): Promise<RestrictionRecord>;
	/** Locks the row for the caller's transaction. */
	abstract lockById(id: string): Promise<RestrictionRecord | null>;
	/** Sets `revokedAt`/`revokedById` if not yet revoked; `null` when someone else did first. */
	abstract revoke(id: string, revokedById: string, at: Date): Promise<RestrictionRecord | null>;
	/** Every restriction (active and past) of the users, newest `startsAt` first. */
	abstract findByUsers(userIds: readonly string[]): Promise<RestrictionRecord[]>;
}
