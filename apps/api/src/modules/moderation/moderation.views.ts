/** Records → contract views for reports (pure). The batched loading is in `ReportViews`. */
import {
	SERVICE_TIME_ZONE,
	type ListingStatus,
	type ModerationAction,
	type Report,
	type ReportTargetPreview,
	type RequestStatus,
	type UserRestriction,
	type UserSummary
} from '@karketplace/contracts';
import type {
	ModerationActionRecord,
	ReportRecord,
	RestrictionRecord
} from './moderation.repository.js';

const memberSince = new Intl.DateTimeFormat('en-US', {
	timeZone: SERVICE_TIME_ZONE,
	month: 'short',
	year: 'numeric'
});

/** Id of the reported listing, request or user. */
export function targetIdOf(report: ReportRecord): string {
	return (report.targetListingId ?? report.targetRequestId ?? report.targetUserId)!;
}

export function listingPreview(
	listing: { id: string; title: string; status: ListingStatus; description: string },
	owner: UserSummary
): ReportTargetPreview {
	return {
		type: 'LISTING',
		id: listing.id,
		title: listing.title,
		status: listing.status,
		owner,
		excerpt: listing.description
	};
}

export function requestPreview(
	request: { id: string; title: string | null; description: string },
	status: RequestStatus,
	owner: UserSummary
): ReportTargetPreview {
	return {
		type: 'REQUEST',
		id: request.id,
		title: request.title ?? request.description.slice(0, 60),
		status,
		owner,
		excerpt: request.description
	};
}

export function userPreview(
	user: { id: string; createdAt: Date },
	owner: UserSummary
): ReportTargetPreview {
	return {
		type: 'USER',
		id: user.id,
		title: owner.displayName,
		status: null,
		owner,
		excerpt: `Member since ${memberSince.format(user.createdAt)}`
	};
}

/** The row behind the report is gone (never expected: reports keep their targets by foreign key). */
export function missingPreview(report: ReportRecord, owner: UserSummary): ReportTargetPreview {
	return {
		type: report.targetType,
		id: targetIdOf(report),
		title: 'Unavailable',
		status: null,
		owner,
		excerpt: ''
	};
}

export function toActionView(a: ModerationActionRecord): ModerationAction {
	return {
		id: a.id,
		type: a.type,
		adminId: a.adminId,
		note: a.note,
		createdAt: a.createdAt.toISOString(),
		restrictionId: a.restrictionId
	};
}

export function toRestrictionView(r: RestrictionRecord): UserRestriction {
	return {
		id: r.id,
		userId: r.userId,
		scope: r.scope,
		reason: r.reason,
		startsAt: r.startsAt.toISOString(),
		endsAt: r.endsAt?.toISOString() ?? null,
		createdBy: r.createdById,
		revokedAt: r.revokedAt?.toISOString() ?? null,
		reportId: r.reportId
	};
}

export function toReportView(
	report: ReportRecord,
	parts: {
		reporter: UserSummary;
		target: ReportTargetPreview;
		resolvedBy: UserSummary | null;
		actions: ModerationActionRecord[];
		ownerRestrictions: RestrictionRecord[];
	}
): Report {
	return {
		id: report.id,
		reporter: parts.reporter,
		target: parts.target,
		reason: report.reason,
		details: report.details,
		status: report.status,
		createdAt: report.createdAt.toISOString(),
		resolvedAt: report.resolvedAt?.toISOString() ?? null,
		resolvedBy: parts.resolvedBy,
		resolutionNote: report.resolutionNote,
		actions: parts.actions.map(toActionView),
		ownerRestrictions: parts.ownerRestrictions.map(toRestrictionView)
	};
}
