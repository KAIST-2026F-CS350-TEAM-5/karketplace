import { Module } from '@nestjs/common';
import { CommonModule } from './common/common.module.js';
import { ConfigModule } from './config/config.module.js';
import { InfrastructureModule } from './infrastructure/infrastructure.module.js';
import { HealthModule } from './modules/health/health.module.js';

@Module({
	imports: [
		// Global foundation: config, persistence/transactions/events/audit/HTTP pipeline, ports.
		ConfigModule,
		CommonModule,
		InfrastructureModule,
		// Features, one directory each under src/modules.
		HealthModule
	]
})
export class AppModule {}
