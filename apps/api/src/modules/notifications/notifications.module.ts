import { Module } from '@nestjs/common';
import { ConversationsModule } from '../conversations/conversations.module.js';
import { ExchangeModule } from '../exchange/exchange.module.js';
import { ListingsModule } from '../listings/listings.module.js';
import { RequestsModule } from '../requests/requests.module.js';
import { UsersModule } from '../users/users.module.js';
import { NotificationFacts } from './notification-rules.js';
import { NotificationSources, PrismaNotificationSources } from './notification-sources.js';
import {
	NotificationPreferenceRepository,
	NotificationRepository
} from './notification.repository.js';
import { NotificationsController } from './notifications.controller.js';
import { NotificationsService } from './notifications.service.js';
import { NotificationsSubscriber } from './notifications.subscriber.js';
import {
	PrismaNotificationPreferenceRepository,
	PrismaNotificationRepository
} from './prisma-notification.repository.js';

/**
 * The in-app inbox. `NotificationsSubscriber` turns domain events into inbox rows
 * (`notification-rules.ts`), restriction emails and Web Push; the controller serves the inbox,
 * preferences and badge counters. Socket frames are the realtime module's job.
 */
@Module({
	imports: [UsersModule, ListingsModule, RequestsModule, ConversationsModule, ExchangeModule],
	controllers: [NotificationsController],
	providers: [
		NotificationsService,
		NotificationsSubscriber,
		NotificationFacts,
		{ provide: NotificationSources, useClass: PrismaNotificationSources },
		{ provide: NotificationRepository, useClass: PrismaNotificationRepository },
		{ provide: NotificationPreferenceRepository, useClass: PrismaNotificationPreferenceRepository }
	],
	exports: [NotificationsService]
})
export class NotificationsModule {}
