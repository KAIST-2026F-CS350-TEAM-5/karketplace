/**
 * Builds `Report` views for any number of report rows with a fixed number of queries (users,
 * listings, requests, actions, restrictions: one each), whatever the page size. Removed content
 * still previews: listings and requests are soft-removed and read here without a visibility check.
 */
import { Injectable } from '@nestjs/common';
import type { Report, UserSummary } from '@karketplace/contracts';
import { ListingsService } from '../listings/listings.service.js';
import { effectiveState } from '../requests/request.policy.js';
import { RequestsService } from '../requests/requests.service.js';
import { UsersService } from '../users/users.service.js';
import {
	ModerationActionRepository,
	RestrictionWriteRepository,
	type ModerationActionRecord,
	type ReportRecord,
	type RestrictionRecord
} from './moderation.repository.js';
import {
	listingPreview,
	missingPreview,
	requestPreview,
	toReportView,
	userPreview
} from './moderation.views.js';

@Injectable()
export class ReportViews {
	constructor(
		private readonly users: UsersService,
		private readonly listingQuery: ListingsService,
		private readonly requestQuery: RequestsService,
		private readonly actions: ModerationActionRepository,
		private readonly restrictions: RestrictionWriteRepository
	) {}

	async one(report: ReportRecord): Promise<Report> {
		const [view] = await this.many([report]);
		return view!;
	}

	/** Views in the input order. */
	async many(reports: readonly ReportRecord[]): Promise<Report[]> {
		if (reports.length === 0) return [];
		const userIds = reports.flatMap((r) => [
			r.reporterId,
			r.targetOwnerId,
			...(r.resolvedById ? [r.resolvedById] : [])
		]);
		const listingIds = reports.flatMap((r) => (r.targetListingId ? [r.targetListingId] : []));
		const requestIds = reports.flatMap((r) => (r.targetRequestId ? [r.targetRequestId] : []));
		const ownerIds = reports.map((r) => r.targetOwnerId);
		const [users, listings, requests, actions, restrictions] = await Promise.all([
			this.users.findManyByIds(userIds),
			this.listingQuery.findManyByIds(listingIds),
			this.requestQuery.findManyByIds(requestIds),
			this.actions.findByReports(reports.map((r) => r.id)),
			this.restrictions.findByUsers(ownerIds)
		]);
		const userById = new Map(users.map((u) => [u.id, u]));
		const listingById = new Map(listings.map((l) => [l.id, l]));
		const requestById = new Map(requests.map((q) => [q.id, q]));
		const actionsByReport = groupBy(actions, (a: ModerationActionRecord) => a.reportId);
		const restrictionsByUser = groupBy(restrictions, (r: RestrictionRecord) => r.userId);
		const summary = (id: string): UserSummary => {
			const user = userById.get(id);
			return { id, displayName: user?.displayName ?? 'Unknown student' };
		};
		const now = new Date();

		return reports.map((report) => {
			const owner = summary(report.targetOwnerId);
			const listing = report.targetListingId ? listingById.get(report.targetListingId) : undefined;
			const request = report.targetRequestId ? requestById.get(report.targetRequestId) : undefined;
			const user = report.targetUserId ? userById.get(report.targetUserId) : undefined;
			const target = listing
				? listingPreview(listing, owner)
				: request
					? requestPreview(request, effectiveState(request, now).status, owner)
					: user
						? userPreview(user, owner)
						: missingPreview(report, owner);
			return toReportView(report, {
				reporter: summary(report.reporterId),
				target,
				resolvedBy: report.resolvedById ? summary(report.resolvedById) : null,
				actions: actionsByReport.get(report.id) ?? [],
				ownerRestrictions: restrictionsByUser.get(report.targetOwnerId) ?? []
			});
		});
	}
}

function groupBy<T>(items: readonly T[], key: (item: T) => string): Map<string, T[]> {
	const groups = new Map<string, T[]>();
	for (const item of items) {
		const k = key(item);
		const group = groups.get(k);
		if (group) group.push(item);
		else groups.set(k, [item]);
	}
	return groups;
}
