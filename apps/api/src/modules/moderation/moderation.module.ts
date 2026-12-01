import { Module } from '@nestjs/common';
import { ListingsModule } from '../listings/listings.module.js';
import { RequestsModule } from '../requests/requests.module.js';
import { UsersModule } from '../users/users.module.js';
import { AdminReportsController, ReportsController } from './moderation.controller.js';
import {
	ModerationActionRepository,
	ReportRepository,
	RestrictionWriteRepository
} from './moderation.repository.js';
import { ModerationService } from './moderation.service.js';
import {
	PrismaModerationActionRepository,
	PrismaReportRepository,
	PrismaRestrictionWriteRepository
} from './prisma-moderation.repository.js';
import { ReportsService } from './reports.service.js';
import { ReportViews } from './report-views.service.js';

/**
 * Reports and moderation: students report listings, item requests and users; administrators
 * review, remove content, restrict and lift, and resolve. Exports:
 * - `ModerationService`: the admin use cases (each asserts `admin.isAdmin` itself).
 * - `ReportViews`: `one(record)` / `many(records)` for anything that renders a `Report`.
 * Nothing periodic: restriction expiry is decided against the clock on every read.
 */
@Module({
	imports: [UsersModule, ListingsModule, RequestsModule],
	controllers: [ReportsController, AdminReportsController],
	providers: [
		ReportsService,
		ModerationService,
		ReportViews,
		{ provide: ReportRepository, useClass: PrismaReportRepository },
		{ provide: ModerationActionRepository, useClass: PrismaModerationActionRepository },
		{ provide: RestrictionWriteRepository, useClass: PrismaRestrictionWriteRepository }
	],
	exports: [ModerationService, ReportViews]
})
export class ModerationModule {}
