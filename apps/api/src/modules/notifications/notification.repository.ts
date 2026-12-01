/**
 * Inbox rows and Web Push preferences (port). The Prisma adapter is
 * `prisma-notification.repository.ts`; every method joins the caller's transaction.
 */
import type { NotificationType } from '@karketplace/contracts';
import type { Notification } from '../../generated/prisma/client.js';
import type { Page } from '../../common/persistence/pagination.js';

export type NotificationRecord = Notification;

/** One inbox row to write: who gets it and what it says. */
export interface NotificationDraft {
	recipientId: string;
	type: NotificationType;
	title: string;
	body: string;
	/** Same-origin app path the notification opens. */
	href: string;
	/** Id of the record it is about (conversation, transaction, listing, ...). */
	resourceId: string | null;
}

export abstract class NotificationRepository {
	abstract createMany(drafts: readonly NotificationDraft[]): Promise<NotificationRecord[]>;
	/** The recipient's inbox, `createdAt` desc, `id` tiebreak. */
	abstract page(
		recipientId: string,
		limit: number,
		cursor?: string
	): Promise<Page<NotificationRecord>>;
	abstract findForRecipient(id: string, recipientId: string): Promise<NotificationRecord | null>;
	/** Sets `readAt` when unset; returns whether it changed. */
	abstract markRead(id: string, recipientId: string, at: Date): Promise<boolean>;
	/** Sets `readAt` on every unread row of the recipient (optionally only rows with `href`). */
	abstract markAllRead(recipientId: string, at: Date, href?: string): Promise<number>;
	abstract countUnread(recipientId: string): Promise<number>;
}

export abstract class NotificationPreferenceRepository {
	/** `null` until the user saved a choice. */
	abstract webPush(userId: string): Promise<boolean | null>;
	abstract setWebPush(userId: string, webPush: boolean): Promise<boolean>;
}
