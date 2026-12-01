import { Controller } from '@nestjs/common';
import { routes, type RouteBodyOutput, type RouteQueryOutput } from '@karketplace/contracts';
import { CurrentUser, type Principal } from '../../common/auth/auth.decorators.js';
import { Endpoint, type EndpointReturn } from '../../common/http/endpoint.decorator.js';
import { IdParam, ValidBody, ValidQuery } from '../../common/http/params.js';
import { ModerationService } from './moderation.service.js';
import { ReportsService } from './reports.service.js';

/** `POST /reports`: any signed-in account. */
@Controller()
export class ReportsController {
	constructor(private readonly reports: ReportsService) {}

	@Endpoint(routes.createReport)
	create(
		@CurrentUser() me: Principal,
		@ValidBody() body: RouteBodyOutput<typeof routes.createReport>
	): Promise<EndpointReturn<typeof routes.createReport>> {
		return this.reports.create(me, body);
	}
}

/**
 * `/admin/reports/*`: every route is `auth: 'admin'` in the contract, so the global guard refuses
 * students (FORBIDDEN) and signed-out callers (UNAUTHENTICATED) before these handlers run; the
 * service checks the administrator again. The admin id always comes from the session.
 */
@Controller()
export class AdminReportsController {
	constructor(private readonly moderation: ModerationService) {}

	@Endpoint(routes.listReports)
	list(
		@CurrentUser() admin: Principal,
		@ValidQuery() q: RouteQueryOutput<typeof routes.listReports>
	): Promise<EndpointReturn<typeof routes.listReports>> {
		return this.moderation.list(admin, q);
	}

	@Endpoint(routes.getReport)
	get(
		@CurrentUser() admin: Principal,
		@IdParam('id') id: string
	): Promise<EndpointReturn<typeof routes.getReport>> {
		return this.moderation.get(admin, id);
	}

	@Endpoint(routes.moderateRemoveContent)
	removeContent(
		@CurrentUser() admin: Principal,
		@IdParam('id') id: string,
		@ValidBody() body: RouteBodyOutput<typeof routes.moderateRemoveContent>
	): Promise<EndpointReturn<typeof routes.moderateRemoveContent>> {
		return this.moderation.removeContent(admin, id, body.note);
	}

	@Endpoint(routes.moderateRestrict)
	restrict(
		@CurrentUser() admin: Principal,
		@IdParam('id') id: string,
		@ValidBody() body: RouteBodyOutput<typeof routes.moderateRestrict>
	): Promise<EndpointReturn<typeof routes.moderateRestrict>> {
		return this.moderation.restrict(admin, id, body);
	}

	@Endpoint(routes.moderateLiftRestriction)
	lift(
		@CurrentUser() admin: Principal,
		@IdParam('reportId') reportId: string,
		@IdParam('restrictionId') restrictionId: string,
		@ValidBody() body: RouteBodyOutput<typeof routes.moderateLiftRestriction>
	): Promise<EndpointReturn<typeof routes.moderateLiftRestriction>> {
		return this.moderation.liftRestriction(admin, reportId, restrictionId, body);
	}

	@Endpoint(routes.resolveReport)
	resolve(
		@CurrentUser() admin: Principal,
		@IdParam('id') id: string,
		@ValidBody() body: RouteBodyOutput<typeof routes.resolveReport>
	): Promise<EndpointReturn<typeof routes.resolveReport>> {
		return this.moderation.resolve(admin, id, body.note);
	}
}
