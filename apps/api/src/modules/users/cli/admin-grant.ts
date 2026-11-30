/**
 * `pnpm --filter @karketplace/api admin:grant <email>`: make a verified account an administrator.
 * The only way to grant the role (nothing in the HTTP API can). Runs a standalone Nest application
 * context (no HTTP server) against the configured database; needs the API build first
 * (`pnpm --filter @karketplace/api build`).
 *
 * Exit codes: 0 granted or already an administrator, 1 usage / unknown or unverified account /
 * failure. Writes a `user.roleGranted` audit entry and publishes `account.updated` for the user on
 * the Valkey realtime channel, the signal for open tabs to re-read `/me`. The guard reads the role
 * from the database on every request, so existing sessions are administrators at once.
 */
import 'reflect-metadata';
import { Logger, Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { CommonModule } from '../../../common/common.module.js';
import { ConfigModule } from '../../../config/config.module.js';
import { RealtimePublisher } from '../../../infrastructure/realtime/realtime-publisher.port.js';
import { InfrastructureModule } from '../../../infrastructure/infrastructure.module.js';
import { AccountsService } from '../accounts.service.js';
import { UsersModule } from '../users.module.js';

@Module({ imports: [ConfigModule, CommonModule, InfrastructureModule, UsersModule] })
class AdminCliModule {}

async function main(): Promise<number> {
	const email = process.argv[2]?.trim().toLowerCase();
	if (!email || process.argv.length > 3) {
		console.error('Usage: pnpm --filter @karketplace/api admin:grant <email>');
		return 1;
	}
	const app = await NestFactory.createApplicationContext(AdminCliModule, {
		logger: ['error', 'warn']
	});
	try {
		const result = await app.get(AccountsService).grantAdmin(email);
		switch (result.outcome) {
			case 'notFound':
				console.error(`No account with the email ${email}.`);
				return 1;
			case 'notVerified':
				console.error(`${email} has not verified its email yet; verify it, then run this again.`);
				return 1;
			case 'alreadyAdmin':
				console.log(`${email} is already an administrator.`);
				return 0;
			case 'granted':
				// The in-process event bus does not reach the running API; tell its sockets directly.
				await app
					.get(RealtimePublisher)
					.publish({ userIds: [result.user.id] }, { type: 'account.updated' })
					.catch((error: unknown) =>
						new Logger('admin:grant').warn(`Realtime notice failed: ${(error as Error).message}`)
					);
				console.log(`${email} is now an administrator.`);
				return 0;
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
