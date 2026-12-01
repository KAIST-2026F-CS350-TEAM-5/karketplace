import { Injectable } from '@nestjs/common';
import {
	decodeCursor,
	keysetOrderBy,
	keysetWhere,
	toPage,
	type Page,
	type SortKey
} from '../../common/persistence/pagination.js';
import { PrismaRepository } from '../../common/persistence/prisma-repository.js';
import type { Prisma } from '../../generated/prisma/client.js';
import {
	NotificationPreferenceRepository,
	NotificationRepository,
	type NotificationDraft,
	type NotificationRecord
} from './notification.repository.js';

/** Newest first (the `recipientId, createdAt desc, id` index). */
const NEWEST: readonly SortKey[] = [
	{ field: 'createdAt', direction: 'desc', type: 'date' },
	{ field: 'id', direction: 'asc', type: 'uuid' }
];

@Injectable()
export class PrismaNotificationRepository
	extends PrismaRepository
	implements NotificationRepository
{
	async createMany(drafts: readonly NotificationDraft[]): Promise<NotificationRecord[]> {
		if (drafts.length === 0) return [];
		return this.db.notification.createManyAndReturn({
			data: drafts.map((draft) => ({ ...draft }))
		});
	}

	async page(
		recipientId: string,
		limit: number,
		cursor?: string
	): Promise<Page<NotificationRecord>> {
		const after = decodeCursor(cursor, NEWEST);
		const rows = await this.db.notification.findMany({
			where: {
				AND: [{ recipientId }, keysetWhere(NEWEST, after) as Prisma.NotificationWhereInput]
			},
			orderBy: keysetOrderBy(NEWEST) as Prisma.NotificationOrderByWithRelationInput[],
			take: limit + 1
		});
		return toPage(rows, limit, NEWEST);
	}

	findForRecipient(id: string, recipientId: string): Promise<NotificationRecord | null> {
		return this.db.notification.findFirst({ where: { id, recipientId } });
	}

	async markRead(id: string, recipientId: string, at: Date): Promise<boolean> {
		const { count } = await this.db.notification.updateMany({
			where: { id, recipientId, readAt: null },
			data: { readAt: at }
		});
		return count > 0;
	}

	async markAllRead(recipientId: string, at: Date, href?: string): Promise<number> {
		const { count } = await this.db.notification.updateMany({
			where: { recipientId, readAt: null, ...(href ? { href } : {}) },
			data: { readAt: at }
		});
		return count;
	}

	countUnread(recipientId: string): Promise<number> {
		return this.db.notification.count({ where: { recipientId, readAt: null } });
	}
}

@Injectable()
export class PrismaNotificationPreferenceRepository
	extends PrismaRepository
	implements NotificationPreferenceRepository
{
	async webPush(userId: string): Promise<boolean | null> {
		const row = await this.db.notificationPreference.findUnique({ where: { userId } });
		return row ? row.webPush : null;
	}

	async setWebPush(userId: string, webPush: boolean): Promise<boolean> {
		const row = await this.db.notificationPreference.upsert({
			where: { userId },
			create: { userId, webPush },
			update: { webPush }
		});
		return row.webPush;
	}
}
