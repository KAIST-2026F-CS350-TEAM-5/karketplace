/**
 * Every scheduled job: its lock name, lock lifetime and body. The bodies are the owning modules'
 * exported services; each is idempotent, so a missed or repeated run is harmless.
 *
 * | Job                  | Body                                   | Schedule (Asia/Seoul)           |
 * |----------------------|----------------------------------------|---------------------------------|
 * | `exchange-overdue`   | `ExchangeOverdueService.cancelOverdue` | every 5 minutes                 |
 * | `request-expiry`     | `RequestStateService.expireOverdue`    | hourly at :07, and 00:01        |
 * | `review-purge`       | `ReviewsService.purgeDeleted`          | daily 03:30                     |
 * | `image-cleanup`      | `ImageCleanupService.run`              | daily 04:00                     |
 * | `restriction-expiry` | `RestrictionExpiryService.announceExpired` | every minute                |
 */
import { Injectable } from '@nestjs/common';
import { ExchangeOverdueService } from '../exchange/exchange-overdue.service.js';
import { RequestStateService } from '../requests/request-state.service.js';
import { ReviewsService } from '../reviews/reviews.service.js';
import { ImageCleanupService } from './image-cleanup.service.js';
import type { JobDefinition } from './job-runner.js';
import { RestrictionExpiryService } from './restriction-expiry.service.js';

export const JOB_NAMES = [
	'exchange-overdue',
	'request-expiry',
	'review-purge',
	'image-cleanup',
	'restriction-expiry'
] as const;
export type JobName = (typeof JOB_NAMES)[number];

const MINUTE = 60_000;

@Injectable()
export class JobCatalog {
	readonly jobs: Readonly<Record<JobName, JobDefinition>>;

	constructor(
		overdue: ExchangeOverdueService,
		requests: RequestStateService,
		reviews: ReviewsService,
		images: ImageCleanupService,
		restrictions: RestrictionExpiryService
	) {
		this.jobs = {
			'exchange-overdue': {
				name: 'exchange-overdue',
				lockTtlMs: 4 * MINUTE,
				run: async () => {
					const r = await overdue.cancelOverdue(new Date());
					return `agreed canceled ${r.agreedCanceled}, proposals canceled ${r.proposalsCanceled}, changes expired ${r.changesExpired}, failed ${r.failed}`;
				}
			},
			'request-expiry': {
				name: 'request-expiry',
				lockTtlMs: 10 * MINUTE,
				run: async () => `requests expired ${await requests.expireOverdue(new Date())}`
			},
			'review-purge': {
				name: 'review-purge',
				lockTtlMs: 10 * MINUTE,
				run: async () => `reviews purged ${await reviews.purgeDeleted()}`
			},
			'image-cleanup': {
				name: 'image-cleanup',
				lockTtlMs: 30 * MINUTE,
				run: async () => {
					const r = await images.run(new Date());
					return `rows deleted ${r.rowsDeleted}, objects deleted ${r.objectsDeleted}, objects failed ${r.objectsFailed}`;
				}
			},
			'restriction-expiry': {
				name: RestrictionExpiryService.JOB,
				lockTtlMs: 50_000,
				run: async () => `expiries announced ${await restrictions.announceExpired(new Date())}`
			}
		};
	}
}
