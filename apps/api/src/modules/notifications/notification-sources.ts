/**
 * The few facts the notification texts need that no feature module exports (message text,
 * meeting time, review rating, restriction row). Read-only port with a Prisma adapter, so the
 * notifications module never reaches into another module's repositories. Everything else (names,
 * listing and request titles, transactions) comes from the modules' exported query services.
 */
import { Injectable } from '@nestjs/common';
import type { RestrictionScope } from '@karketplace/contracts';
import { PrismaRepository } from '../../common/persistence/prisma-repository.js';

export interface MessageFacts {
	senderId: string | null;
	body: string;
}

export interface RestrictionFacts {
	userId: string;
	scope: RestrictionScope;
	reason: string;
	startsAt: Date;
	endsAt: Date | null;
}

export abstract class NotificationSources {
	abstract message(id: string): Promise<MessageFacts | null>;
	abstract arrangementTime(id: string): Promise<Date | null>;
	abstract reviewRating(id: string): Promise<number | null>;
	abstract restriction(id: string): Promise<RestrictionFacts | null>;
}

@Injectable()
export class PrismaNotificationSources extends PrismaRepository implements NotificationSources {
	message(id: string): Promise<MessageFacts | null> {
		return this.db.message.findUnique({ where: { id }, select: { senderId: true, body: true } });
	}

	async arrangementTime(id: string): Promise<Date | null> {
		const row = await this.db.exchangeArrangement.findUnique({
			where: { id },
			select: { scheduledAt: true }
		});
		return row?.scheduledAt ?? null;
	}

	async reviewRating(id: string): Promise<number | null> {
		const row = await this.db.review.findUnique({ where: { id }, select: { rating: true } });
		return row?.rating ?? null;
	}

	restriction(id: string): Promise<RestrictionFacts | null> {
		return this.db.userRestriction.findUnique({
			where: { id },
			select: { userId: true, scope: true, reason: true, startsAt: true, endsAt: true }
		});
	}
}
