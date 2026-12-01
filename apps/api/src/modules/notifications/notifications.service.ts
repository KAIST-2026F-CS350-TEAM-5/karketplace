/**
 * The inbox: reading and marking notifications, Web Push preferences, the badge counters, and the
 * write side the subscriber uses (`record`, `markConversationRead`). Writes publish
 * `notification.created` per row and `notifications.read` when a counter dropped; the realtime
 * module turns those into `notification.created` / `unread.changed` frames.
 */
import { Injectable } from '@nestjs/common';
import type {
	AppNotification,
	NotificationPreferences,
	UnreadCounts
} from '@karketplace/contracts';
import type { Principal } from '../../common/auth/auth.decorators.js';
import { notFound } from '../../common/errors/app-error.js';
import { EventBus } from '../../common/events/event-bus.js';
import { mapPage, type Page } from '../../common/persistence/pagination.js';
import { Transactional } from '../../common/persistence/transactional.js';
import { ConversationQueryService } from '../conversations/conversation-query.service.js';
import {
	NotificationPreferenceRepository,
	NotificationRepository,
	type NotificationDraft,
	type NotificationRecord
} from './notification.repository.js';
import { toNotificationView } from './notifications.views.js';

const NOT_FOUND = 'This notification does not exist.';

@Injectable()
export class NotificationsService {
	constructor(
		private readonly notifications: NotificationRepository,
		private readonly preferences: NotificationPreferenceRepository,
		private readonly conversations: ConversationQueryService,
		private readonly events: EventBus
	) {}

	/* ---------- inbox routes ---------- */

	async list(me: Principal, limit: number, cursor?: string): Promise<Page<AppNotification>> {
		return mapPage(await this.notifications.page(me.id, limit, cursor), toNotificationView);
	}

	/** Idempotent; keeps the first `readAt`. Another user's id answers like a missing one. */
	@Transactional()
	async markRead(me: Principal, id: string): Promise<void> {
		const found = await this.notifications.findForRecipient(id, me.id);
		if (!found) throw notFound(NOT_FOUND);
		if (await this.notifications.markRead(id, me.id, new Date())) {
			await this.events.publish('notifications.read', { userId: me.id });
		}
	}

	@Transactional()
	async markAllRead(me: Principal): Promise<void> {
		if ((await this.notifications.markAllRead(me.id, new Date())) > 0) {
			await this.events.publish('notifications.read', { userId: me.id });
		}
	}

	async preferencesOf(me: Principal): Promise<NotificationPreferences> {
		return { webPush: (await this.preferences.webPush(me.id)) ?? false };
	}

	@Transactional()
	async updatePreferences(
		me: Principal,
		input: NotificationPreferences
	): Promise<NotificationPreferences> {
		return { webPush: await this.preferences.setWebPush(me.id, input.webPush) };
	}

	async unreadCounts(me: Principal): Promise<UnreadCounts> {
		const [notifications, messages] = await Promise.all([
			this.notifications.countUnread(me.id),
			this.conversations.unreadTotalFor(me.id)
		]);
		return { notifications, messages };
	}

	/* ---------- used by the subscriber ---------- */

	/** Store inbox rows; each announces `notification.created` after commit. */
	@Transactional()
	async record(drafts: readonly NotificationDraft[]): Promise<NotificationRecord[]> {
		const rows = await this.notifications.createMany(drafts);
		for (const n of rows) {
			await this.events.publish('notification.created', {
				notificationId: n.id,
				recipientId: n.recipientId,
				type: n.type
			});
		}
		return rows;
	}

	/**
	 * `conversation.read`: mark the user's unread notifications that open this conversation, and
	 * announce `notifications.read` only if that or the read marker changed anything.
	 */
	@Transactional()
	async markConversationRead(
		userId: string,
		conversationId: string,
		messagesChanged: boolean
	): Promise<number> {
		const marked = await this.notifications.markAllRead(
			userId,
			new Date(),
			`/conversations/${conversationId}`
		);
		if (marked > 0 || messagesChanged) {
			await this.events.publish('notifications.read', { userId });
		}
		return marked;
	}

	async webPushEnabled(userId: string): Promise<boolean> {
		return (await this.preferences.webPush(userId)) ?? false;
	}
}
