/**
 * The administrators' use cases on reports. Each write is one `@Transactional()` method that:
 * asserts the principal is an administrator (the guard already did for the HTTP routes; this
 * covers any other caller), locks the report row, asks the policy, makes the change, records a
 * `ModerationAction`, writes the audit log and publishes its events (delivered after commit).
 *
 *   await this.moderation.restrict(admin, reportId, { userId, scope, durationDays, reason });
 *
 * Restrictions take effect at once: `RestrictionPolicy.restrictionsChanged(userId)` drops the
 * Valkey lookup now and after commit and publishes `account.changed` (→ `account.updated`).
 * Temporary restrictions stop applying when `endsAt` passes, without a job: every read checks the
 * end against the clock.
 */
import { Injectable } from '@nestjs/common';
import type {
	LiftRestrictionBody,
	Report,
	ReportListQuery,
	RestrictionBody
} from '@karketplace/contracts';
import { AuditLogService } from '../../common/audit/audit-log.service.js';
import type { Principal } from '../../common/auth/auth.decorators.js';
import { AppError, forbidden, notFound, validation } from '../../common/errors/app-error.js';
import { EventBus } from '../../common/events/event-bus.js';
import { isUuid } from '../../common/http/params.js';
import type { Page } from '../../common/persistence/pagination.js';
import { Transactional } from '../../common/persistence/transactional.js';
import { ListingStateService } from '../listings/listing-state.service.js';
import { RequestStateService } from '../requests/request-state.service.js';
import { RestrictionPolicy } from '../users/restriction-policy.service.js';
import { UsersService } from '../users/users.service.js';
import {
	canLift,
	liftNote,
	MODERATION_MESSAGES,
	moderationDecision,
	needsNoActionRecord,
	removalActionType,
	restrictDecision,
	restrictionEnd,
	restrictionNote,
	type ModerationVerb
} from './moderation.policy.js';
import {
	ModerationActionRepository,
	ReportRepository,
	RestrictionWriteRepository,
	type ReportRecord
} from './moderation.repository.js';
import { targetIdOf } from './moderation.views.js';
import { ReportViews } from './report-views.service.js';

@Injectable()
export class ModerationService {
	constructor(
		private readonly reports: ReportRepository,
		private readonly actions: ModerationActionRepository,
		private readonly restrictionRows: RestrictionWriteRepository,
		private readonly views: ReportViews,
		private readonly listingState: ListingStateService,
		private readonly requestState: RequestStateService,
		private readonly users: UsersService,
		private readonly restrictions: RestrictionPolicy,
		private readonly audit: AuditLogService,
		private readonly events: EventBus
	) {}

	/* ---------- reads ---------- */

	/** `listReports`: OPEN before RESOLVED, newest first, optional status filter. */
	async list(admin: Principal, query: ReportListQuery): Promise<Page<Report>> {
		assertAdmin(admin);
		const page = await this.reports.page(query.status, query.limit, query.cursor);
		return { items: await this.views.many(page.items), nextCursor: page.nextCursor };
	}

	/** `getReport`. */
	async get(admin: Principal, reportId: string): Promise<Report> {
		assertAdmin(admin);
		const report = await this.reports.findById(reportId);
		if (!report) throw notFound(MODERATION_MESSAGES.reportMissing);
		return this.views.one(report);
	}

	/* ---------- actions ---------- */

	/** `moderateRemoveContent`: removes the listing or request (does not resolve the report). */
	@Transactional()
	async removeContent(admin: Principal, reportId: string, note: string): Promise<Report> {
		const report = await this.lockFor(admin, reportId, 'removeContent');
		// The policy already refused USER targets; this narrows the type.
		if (report.targetType === 'USER') throw validation(MODERATION_MESSAGES.userHasNoContent);
		const targetId = targetIdOf(report);
		const removed =
			report.targetType === 'LISTING'
				? await this.listingState.removeByAdmin(targetId, admin)
				: await this.requestState.removeByAdmin(targetId, admin);
		const ownerId = 'ownerId' in removed ? removed.ownerId : removed.requesterId;
		await this.actions.create({
			reportId: report.id,
			type: removalActionType(report.targetType),
			adminId: admin.id,
			note,
			restrictionId: null
		});
		await this.audit.record({
			action: 'report.contentRemoved',
			actorId: admin.id,
			targetType: 'Report',
			targetId: report.id,
			metadata: { contentType: report.targetType, contentId: targetId }
		});
		await this.events.publish('content.removed', {
			reportId: report.id,
			targetType: report.targetType,
			targetId,
			ownerId
		});
		await this.events.publish('report.changed', { reportId: report.id });
		return this.views.one(report);
	}

	/** `moderateRestrict`: restricts the report target's owner (does not resolve the report). */
	@Transactional()
	async restrict(admin: Principal, reportId: string, input: RestrictionBody): Promise<Report> {
		const report = await this.lockFor(admin, reportId, 'restrict');
		const userId = input.userId.toLowerCase();
		const account = isUuid(userId) ? await this.users.findById(userId) : null;
		const verdict = restrictDecision(report, userId, account);
		if (!verdict.ok) throw new AppError(verdict.code, verdict.message);
		const now = new Date();
		const durationDays = input.durationDays ?? null;
		const restriction = await this.restrictionRows.create({
			userId,
			scope: input.scope,
			reason: input.reason,
			startsAt: now,
			endsAt: restrictionEnd(now, durationDays),
			createdById: admin.id,
			reportId: report.id
		});
		await this.actions.create({
			reportId: report.id,
			type: 'RESTRICT_USER',
			adminId: admin.id,
			note: restrictionNote(input.scope, durationDays),
			restrictionId: restriction.id
		});
		await this.audit.record({
			action: 'restriction.created',
			actorId: admin.id,
			targetType: 'UserRestriction',
			targetId: restriction.id,
			metadata: {
				reportId: report.id,
				userId: restriction.userId,
				scope: restriction.scope,
				endsAt: restriction.endsAt?.toISOString() ?? null
			}
		});
		await this.restrictions.restrictionsChanged(restriction.userId);
		await this.events.publish('user.restricted', {
			restrictionId: restriction.id,
			userId: restriction.userId,
			reportId: report.id,
			scope: restriction.scope,
			endsAt: restriction.endsAt?.toISOString() ?? null
		});
		await this.events.publish('report.changed', { reportId: report.id });
		return this.views.one(report);
	}

	/** `moderateLiftRestriction`: lifts one restriction in force of the report target's owner. */
	@Transactional()
	async liftRestriction(
		admin: Principal,
		reportId: string,
		restrictionId: string,
		input: LiftRestrictionBody
	): Promise<Report> {
		const report = await this.lockFor(admin, reportId, 'liftRestriction');
		const now = new Date();
		const restriction = await this.restrictionRows.lockById(restrictionId);
		if (!canLift(restriction, report.targetOwnerId, now)) {
			throw notFound(MODERATION_MESSAGES.restrictionNotActive);
		}
		const lifted = await this.restrictionRows.revoke(restriction!.id, admin.id, now);
		if (!lifted) throw notFound(MODERATION_MESSAGES.restrictionNotActive);
		await this.actions.create({
			reportId: report.id,
			type: 'LIFT_RESTRICTION',
			adminId: admin.id,
			note: liftNote(input.note ?? ''),
			restrictionId: lifted.id
		});
		await this.audit.record({
			action: 'restriction.lifted',
			actorId: admin.id,
			targetType: 'UserRestriction',
			targetId: lifted.id,
			metadata: { reportId: report.id, userId: lifted.userId, scope: lifted.scope }
		});
		await this.restrictions.restrictionsChanged(lifted.userId);
		await this.events.publish('user.restrictionLifted', {
			restrictionId: lifted.id,
			userId: lifted.userId,
			reportId: report.id
		});
		await this.events.publish('report.changed', { reportId: report.id });
		return this.views.one(report);
	}

	/** `resolveReport`: OPEN → RESOLVED; NO_ACTION recorded when nothing was done. */
	@Transactional()
	async resolve(admin: Principal, reportId: string, note: string): Promise<Report> {
		const report = await this.lockFor(admin, reportId, 'resolve');
		if (needsNoActionRecord(await this.actions.countForReport(report.id))) {
			await this.actions.create({
				reportId: report.id,
				type: 'NO_ACTION',
				adminId: admin.id,
				note,
				restrictionId: null
			});
		}
		const resolved = await this.reports.resolve(report.id, {
			resolvedById: admin.id,
			resolvedAt: new Date(),
			resolutionNote: note
		});
		await this.audit.record({
			action: 'report.resolved',
			actorId: admin.id,
			targetType: 'Report',
			targetId: resolved.id
		});
		await this.events.publish('report.resolved', {
			reportId: resolved.id,
			reporterId: resolved.reporterId
		});
		await this.events.publish('report.changed', { reportId: resolved.id });
		return this.views.one(resolved);
	}

	/* ---------- engine ---------- */

	/** Admin check, row lock, NOT_FOUND / policy verdict. */
	private async lockFor(
		admin: Principal,
		reportId: string,
		verb: ModerationVerb
	): Promise<ReportRecord> {
		assertAdmin(admin);
		const report = await this.reports.lockById(reportId);
		if (!report) throw notFound(MODERATION_MESSAGES.reportMissing);
		const verdict = moderationDecision(verb, report);
		if (!verdict.ok) throw new AppError(verdict.code, verdict.message);
		return report;
	}
}

/** Defence in depth: the HTTP guard already requires an administrator on every `/admin/*` route. */
function assertAdmin(principal: Principal): void {
	if (!principal.isAdmin || principal.role !== 'ADMIN') {
		throw forbidden(MODERATION_MESSAGES.adminsOnly);
	}
}
