import { Module, type DynamicModule } from '@nestjs/common';
import { ScheduleModule } from '@nestjs/schedule';
import { loadConfig } from '../../config/config.schema.js';
import { ExchangeModule } from '../exchange/exchange.module.js';
import { RequestsModule } from '../requests/requests.module.js';
import { ReviewsModule } from '../reviews/reviews.module.js';
import {
	ImageCleanupService,
	PrismaStaleImageRepository,
	StaleImageRepository
} from './image-cleanup.service.js';
import { JobCatalog } from './job-catalog.js';
import { JobRunner } from './job-runner.js';
import {
	EndedRestrictionRepository,
	JobCheckpoint,
	PrismaEndedRestrictionRepository,
	RestrictionExpiryService,
	ValkeyJobCheckpoint
} from './restriction-expiry.service.js';
import { ScheduledJobs } from './scheduled-jobs.js';

/**
 * Scheduled work, in process, under a Valkey lock per job (`JobRunner`). `JobCatalog` lists the
 * jobs; `ScheduledJobs` holds the cron schedule and is only registered by `JobsModule.forApp()`
 * when `JOBS_ENABLED` is on. The `job:run <name>` command imports this module without a schedule.
 */
@Module({
	imports: [ExchangeModule, RequestsModule, ReviewsModule],
	providers: [
		JobRunner,
		JobCatalog,
		ImageCleanupService,
		RestrictionExpiryService,
		{ provide: StaleImageRepository, useClass: PrismaStaleImageRepository },
		{ provide: EndedRestrictionRepository, useClass: PrismaEndedRestrictionRepository },
		{ provide: JobCheckpoint, useClass: ValkeyJobCheckpoint }
	],
	exports: [JobRunner, JobCatalog]
})
export class JobsModule {
	/** The API process: the jobs plus the schedule, unless `JOBS_ENABLED=false`. */
	static forApp(): DynamicModule {
		const enabled = loadConfig().jobsEnabled;
		return {
			module: JobsModule,
			imports: enabled ? [ScheduleModule.forRoot()] : [],
			providers: enabled ? [ScheduledJobs] : []
		};
	}
}
