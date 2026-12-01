/**
 * `pnpm --filter @karketplace/api job:run <name>` (after `build`): run one scheduled job now,
 * under the same Valkey lock as the scheduler, and print its summary. Events it raises go through
 * the notifications module and Valkey to the sockets held by the running API.
 *
 * Exit codes: 0 ran, 2 skipped (another process holds the lock), 1 usage or failure.
 */
import 'reflect-metadata';
import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { CommonModule } from '../../../common/common.module.js';
import { ConfigModule } from '../../../config/config.module.js';
import { InfrastructureModule } from '../../../infrastructure/infrastructure.module.js';
import { NotificationsModule } from '../../notifications/notifications.module.js';
import { RealtimeEventsModule } from '../../realtime/realtime-events.module.js';
import { JOB_NAMES, JobCatalog, type JobName } from '../job-catalog.js';
import { JobRunner } from '../job-runner.js';
import { JobsModule } from '../jobs.module.js';

@Module({
	imports: [
		ConfigModule,
		CommonModule,
		InfrastructureModule,
		JobsModule,
		NotificationsModule,
		RealtimeEventsModule
	]
})
class JobCliModule {}

async function main(): Promise<number> {
	const name = process.argv[2] as JobName | undefined;
	if (!name || !JOB_NAMES.includes(name) || process.argv.length > 3) {
		console.error(`Usage: job:run <${JOB_NAMES.join('|')}>`);
		return 1;
	}
	const app = await NestFactory.createApplicationContext(JobCliModule, {
		logger: ['log', 'error', 'warn']
	});
	try {
		const outcome = await app.get(JobRunner).run(app.get(JobCatalog).jobs[name]);
		switch (outcome.status) {
			case 'ran':
				console.log(`${name}: ${outcome.summary}`);
				return 0;
			case 'skipped':
				console.log(`${name}: skipped, another process holds the lock`);
				return 2;
			case 'failed':
				return 1;
		}
	} finally {
		await app.close();
	}
}

main().then(
	(code) => process.exit(code),
	(error: unknown) => {
		console.error(error instanceof Error ? error.message : error);
		process.exit(1);
	}
);
