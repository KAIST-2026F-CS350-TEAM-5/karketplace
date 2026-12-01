/**
 * Runs one job under its Valkey lock (`JobLock`, key `kp:lock:<name>`), so only one replica does
 * the work per tick; logs a one-line summary and never throws (a scheduler tick must not crash).
 */
import { Injectable, Logger } from '@nestjs/common';
import { JobLock } from '../../infrastructure/valkey/valkey-stores.js';

export interface JobDefinition {
	/** Lock and log name. */
	readonly name: string;
	/** The lock expires after this even if the process dies mid-run. */
	readonly lockTtlMs: number;
	/** Does the work; returns the summary to log. */
	readonly run: () => Promise<string>;
}

export type JobOutcome =
	| { status: 'ran'; summary: string; ms: number }
	| { status: 'skipped' }
	| { status: 'failed'; error: string };

@Injectable()
export class JobRunner {
	private readonly logger = new Logger('Jobs');

	constructor(private readonly lock: JobLock) {}

	async run(job: JobDefinition): Promise<JobOutcome> {
		const started = Date.now();
		let summary = '';
		try {
			const ran = await this.lock.runExclusive(job.name, job.lockTtlMs, async () => {
				summary = await job.run();
			});
			if (!ran) {
				this.logger.debug(`${job.name}: skipped, another process holds the lock`);
				return { status: 'skipped' };
			}
			const ms = Date.now() - started;
			this.logger.log(`${job.name}: ${summary} (${ms} ms)`);
			return { status: 'ran', summary, ms };
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			this.logger.error(
				`${job.name}: failed: ${message}`,
				error instanceof Error ? error.stack : undefined
			);
			return { status: 'failed', error: message };
		}
	}
}
