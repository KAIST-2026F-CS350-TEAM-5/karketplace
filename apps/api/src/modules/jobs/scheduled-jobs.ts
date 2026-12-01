/**
 * The schedule (`@nestjs/schedule`, cron in Asia/Seoul). Registered only when `JOBS_ENABLED` is
 * on; every replica may schedule, the job lock picks one runner per tick.
 */
import { Injectable } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { SERVICE_TIME_ZONE } from '@karketplace/contracts';
import { JobCatalog, type JobName } from './job-catalog.js';
import { JobRunner } from './job-runner.js';

const tz = { timeZone: SERVICE_TIME_ZONE } as const;

@Injectable()
export class ScheduledJobs {
	constructor(
		private readonly catalog: JobCatalog,
		private readonly runner: JobRunner
	) {}

	@Cron('*/5 * * * *', { name: 'exchange-overdue', ...tz })
	exchangeOverdue(): Promise<void> {
		return this.run('exchange-overdue');
	}

	@Cron('7 * * * *', { name: 'request-expiry-hourly', ...tz })
	requestExpiryHourly(): Promise<void> {
		return this.run('request-expiry');
	}

	/** Deadlines end at midnight in Korea; close them right after. */
	@Cron('1 0 * * *', { name: 'request-expiry-midnight', ...tz })
	requestExpiryMidnight(): Promise<void> {
		return this.run('request-expiry');
	}

	@Cron('30 3 * * *', { name: 'review-purge', ...tz })
	reviewPurge(): Promise<void> {
		return this.run('review-purge');
	}

	@Cron('0 4 * * *', { name: 'image-cleanup', ...tz })
	imageCleanup(): Promise<void> {
		return this.run('image-cleanup');
	}

	@Cron('* * * * *', { name: 'restriction-expiry', ...tz })
	restrictionExpiry(): Promise<void> {
		return this.run('restriction-expiry');
	}

	private async run(name: JobName): Promise<void> {
		await this.runner.run(this.catalog.jobs[name]);
	}
}
