/**
 * Consumes domain events after commit: inbox rows (through `NOTIFICATION_RULES`), the
 * conversation-read clean-up, account emails for restriction matters, and Web Push for users who
 * turned it on. Runs outside the publisher's transaction; the event bus logs and isolates any
 * failure, so a handler error never fails the request that caused the event.
 */
import { Inject, Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import type { DomainEventMap, DomainEventName } from '../../common/events/domain-events.js';
import { EventBus } from '../../common/events/event-bus.js';
import { APP_CONFIG, type AppConfig } from '../../config/config.schema.js';
import { EmailSender } from '../../infrastructure/email/email-sender.port.js';
import { PushSender } from '../../infrastructure/push/push-sender.port.js';
import { UsersService } from '../users/users.service.js';
import { NotificationFacts, NOTIFICATION_RULES } from './notification-rules.js';
import {
	PUSH_MESSAGE,
	restrictionEmail,
	restrictionLiftedEmail,
	type AccountEmail
} from './notification.policy.js';
import { NotificationsService } from './notifications.service.js';

@Injectable()
export class NotificationsSubscriber implements OnModuleInit {
	private readonly logger = new Logger('Notifications');

	constructor(
		private readonly events: EventBus,
		private readonly notifications: NotificationsService,
		private readonly facts: NotificationFacts,
		private readonly users: UsersService,
		private readonly email: EmailSender,
		private readonly push: PushSender,
		@Inject(APP_CONFIG) private readonly config: AppConfig
	) {}

	onModuleInit(): void {
		for (const name of Object.keys(NOTIFICATION_RULES) as DomainEventName[]) {
			this.events.subscribe(name, (event) => this.applyRule(name, event.payload));
		}
		this.events.subscribe('conversation.read', ({ payload: e }) =>
			this.notifications.markConversationRead(e.userId, e.conversationId, e.messagesChanged)
		);
		this.events.subscribe('notification.created', ({ payload: e }) =>
			this.pushIfWanted(e.recipientId)
		);
		this.events.subscribe('user.restricted', ({ payload: e }) =>
			this.accountEmail(e.userId, e.restrictionId, (name, r) =>
				restrictionEmail(name, r, this.config.appOrigin)
			)
		);
		this.events.subscribe('user.restrictionLifted', ({ payload: e }) =>
			this.accountEmail(e.userId, e.restrictionId, (name, r) =>
				restrictionLiftedEmail(name, r.scope, this.config.appOrigin)
			)
		);
	}

	private async applyRule<N extends DomainEventName>(name: N, payload: DomainEventMap[N]) {
		const rule = NOTIFICATION_RULES[name];
		if (!rule) return;
		const drafts = await rule(payload, this.facts);
		if (drafts.length > 0) await this.notifications.record(drafts);
	}

	private async pushIfWanted(userId: string): Promise<void> {
		if (await this.notifications.webPushEnabled(userId)) await this.push.send(userId, PUSH_MESSAGE);
	}

	private async accountEmail(
		userId: string,
		restrictionId: string,
		build: (
			name: string,
			restriction: NonNullable<Awaited<ReturnType<NotificationFacts['sources']['restriction']>>>
		) => AccountEmail
	): Promise<void> {
		const [user, restriction] = await Promise.all([
			this.users.findById(userId),
			this.facts.sources.restriction(restrictionId)
		]);
		if (!user || !restriction) return;
		const message = build(user.displayName, restriction);
		await this.email.send({ to: user.email, ...message });
		this.logger.log(`Account email "${message.subject}" sent to user=${userId}`);
	}
}
