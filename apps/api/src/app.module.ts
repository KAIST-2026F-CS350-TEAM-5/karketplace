import { Module } from '@nestjs/common';
import { CommonModule } from './common/common.module.js';
import { ConfigModule } from './config/config.module.js';
import { InfrastructureModule } from './infrastructure/infrastructure.module.js';
import { AuthModule } from './modules/auth/auth.module.js';
import { ConversationsModule } from './modules/conversations/conversations.module.js';
import { ExchangeModule } from './modules/exchange/exchange.module.js';
import { HealthModule } from './modules/health/health.module.js';
import { ImagesModule } from './modules/images/images.module.js';
import { JobsModule } from './modules/jobs/jobs.module.js';
import { ListingsModule } from './modules/listings/listings.module.js';
import { ModerationModule } from './modules/moderation/moderation.module.js';
import { NotificationsModule } from './modules/notifications/notifications.module.js';
import { RealtimeModule } from './modules/realtime/realtime.module.js';
import { RequestsModule } from './modules/requests/requests.module.js';
import { ReviewsModule } from './modules/reviews/reviews.module.js';
import { UsersModule } from './modules/users/users.module.js';

@Module({
	imports: [
		// Global foundation: config, persistence/transactions/events/audit/HTTP pipeline, ports.
		ConfigModule,
		CommonModule,
		InfrastructureModule,
		// Features, one directory each under src/modules.
		HealthModule,
		AuthModule,
		UsersModule,
		ListingsModule,
		ImagesModule,
		RequestsModule,
		ConversationsModule,
		ExchangeModule,
		ReviewsModule,
		ModerationModule,
		NotificationsModule,
		RealtimeModule,
		JobsModule.forApp()
	]
})
export class AppModule {}
