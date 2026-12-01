/**
 * `createReport`: a signed-in student (or administrator) reports a listing, an item request or a
 * user. Checks in the route comment's order: guard REVIEW_OR_REPORT, target exists and is visible
 * to the reporter, not their own, no OPEN report of theirs on it (the partial unique index is the
 * backstop for two parallel submits).
 */
import { Injectable } from '@nestjs/common';
import type { Id, ReportBody, ReportTargetType } from '@karketplace/contracts';
import type { Principal } from '../../common/auth/auth.decorators.js';
import { AppError, conflict, notFound } from '../../common/errors/app-error.js';
import { EventBus } from '../../common/events/event-bus.js';
import { isUuid } from '../../common/http/params.js';
import { Transactional } from '../../common/persistence/transactional.js';
import { isUniqueViolation } from '../../common/persistence/unique-violation.js';
import { isVisibleTo as listingVisibleTo } from '../listings/listing.policy.js';
import { ListingsService } from '../listings/listings.service.js';
import { isVisibleTo as requestVisibleTo } from '../requests/request.policy.js';
import { RequestsService } from '../requests/requests.service.js';
import { RestrictionPolicy } from '../users/restriction-policy.service.js';
import { UsersService } from '../users/users.service.js';
import { MODERATION_MESSAGES, reportDecision } from './moderation.policy.js';
import { ReportRepository } from './moderation.repository.js';

@Injectable()
export class ReportsService {
	constructor(
		private readonly reports: ReportRepository,
		private readonly listingQuery: ListingsService,
		private readonly requestQuery: RequestsService,
		private readonly users: UsersService,
		private readonly restrictions: RestrictionPolicy,
		private readonly events: EventBus
	) {}

	@Transactional()
	async create(me: Principal, input: ReportBody): Promise<{ id: Id }> {
		await this.restrictions.assertAllowed(me.id, 'REVIEW_OR_REPORT');
		if (!isUuid(input.targetId)) throw notFound(MODERATION_MESSAGES.targetMissing);
		const targetId = input.targetId.toLowerCase();
		const ownerId = await this.ownerOfVisibleTarget(me, input.targetType, targetId);
		const verdict = reportDecision(
			me.id,
			ownerId,
			await this.reports.hasOpenReport(me.id, input.targetType, targetId)
		);
		if (!verdict.ok) throw new AppError(verdict.code, verdict.message);
		let id: string;
		try {
			({ id } = await this.reports.create({
				reporterId: me.id,
				targetType: input.targetType,
				targetId,
				targetOwnerId: ownerId,
				reason: input.reason,
				details: input.details ?? null
			}));
		} catch (error) {
			if (isUniqueViolation(error)) throw conflict(MODERATION_MESSAGES.duplicate);
			throw error;
		}
		await this.events.publish('report.changed', { reportId: id });
		return { id };
	}

	/** The account behind the target, or NOT_FOUND when it is missing or hidden from the reporter. */
	private async ownerOfVisibleTarget(
		me: Principal,
		targetType: ReportTargetType,
		targetId: string
	): Promise<string> {
		const viewer = { id: me.id, isAdmin: me.isAdmin };
		switch (targetType) {
			case 'LISTING': {
				const listing = await this.listingQuery.findById(targetId);
				if (listing && listingVisibleTo(listing, viewer)) return listing.ownerId;
				break;
			}
			case 'REQUEST': {
				const request = await this.requestQuery.findById(targetId);
				if (request && requestVisibleTo(request, viewer)) return request.requesterId;
				break;
			}
			case 'USER': {
				const user = await this.users.findById(targetId);
				if (user && user.status === 'ACTIVE') return user.id;
				break;
			}
		}
		throw notFound(MODERATION_MESSAGES.targetMissing);
	}
}
