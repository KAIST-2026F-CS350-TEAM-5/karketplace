import { Inject, Injectable, type OnModuleDestroy } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { APP_CONFIG, type AppConfig } from '../../config/config.schema.js';
import { PrismaClient } from '../../generated/prisma/client.js';

/**
 * The Prisma client (driver adapter `pg`). Feature code never injects it directly: repositories
 * extend `PrismaRepository` and use `this.db`, which joins the ambient transaction. The health
 * probe, which is not a feature module, injects it to run `SELECT 1`.
 */
@Injectable()
export class PrismaService extends PrismaClient implements OnModuleDestroy {
	constructor(@Inject(APP_CONFIG) config: AppConfig) {
		super({ adapter: new PrismaPg({ connectionString: config.databaseUrl }) });
	}

	async onModuleDestroy(): Promise<void> {
		await this.$disconnect();
	}
}
