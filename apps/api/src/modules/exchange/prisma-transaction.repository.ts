import { Injectable } from '@nestjs/common';
import type { ArrangementStatus, TransactionStatus } from '@karketplace/contracts';
import { PrismaRepository } from '../../common/persistence/prisma-repository.js';
import {
	ArrangementRepository,
	TransactionRepository,
	type ArrangementRecord,
	type NewArrangement,
	type NewTransaction,
	type TransactionChange,
	type TransactionRecord
} from './transaction.repository.js';

@Injectable()
export class PrismaTransactionRepository extends PrismaRepository implements TransactionRepository {
	async lockListing(listingId: string): Promise<void> {
		await this.db.$queryRaw`SELECT id FROM "Listing" WHERE id = ${listingId}::uuid FOR UPDATE`;
	}

	async lockById(id: string): Promise<TransactionRecord | null> {
		const locked = await this.db.$queryRaw<{ id: string }[]>`
			SELECT id FROM "Transaction" WHERE id = ${id}::uuid FOR UPDATE`;
		if (locked.length === 0) return null;
		return this.db.transaction.findUnique({ where: { id } });
	}

	findById(id: string): Promise<TransactionRecord | null> {
		return this.db.transaction.findUnique({ where: { id } });
	}

	findManyByIds(ids: readonly string[]): Promise<TransactionRecord[]> {
		if (ids.length === 0) return Promise.resolve([]);
		return this.db.transaction.findMany({ where: { id: { in: [...new Set(ids)] } } });
	}

	findActiveByConversation(conversationId: string): Promise<TransactionRecord | null> {
		return this.db.transaction.findFirst({
			where: { conversationId, status: { in: ['PROPOSED', 'AGREED'] } },
			orderBy: [{ createdAt: 'desc' }, { id: 'asc' }]
		});
	}

	findLatestByConversation(conversationId: string): Promise<TransactionRecord | null> {
		return this.db.transaction.findFirst({
			where: { conversationId },
			orderBy: [{ createdAt: 'desc' }, { id: 'asc' }]
		});
	}

	findByListing(
		listingId: string,
		statuses?: readonly TransactionStatus[]
	): Promise<TransactionRecord[]> {
		return this.db.transaction.findMany({
			where: { listingId, ...(statuses ? { status: { in: [...statuses] } } : {}) },
			orderBy: [{ createdAt: 'asc' }, { id: 'asc' }]
		});
	}

	findByUser(userId: string): Promise<TransactionRecord[]> {
		return this.db.transaction.findMany({
			where: { OR: [{ providerId: userId }, { receiverId: userId }] },
			orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }]
		});
	}

	async findAgreedByListings(
		listingIds: readonly string[]
	): Promise<Map<string, TransactionRecord>> {
		if (listingIds.length === 0) return new Map();
		const rows = await this.db.transaction.findMany({
			where: { listingId: { in: [...new Set(listingIds)] }, status: 'AGREED' }
		});
		return new Map(rows.map((t) => [t.listingId, t]));
	}

	async existsAgreed(listingId: string): Promise<boolean> {
		const found = await this.db.transaction.findFirst({
			where: { listingId, status: 'AGREED' },
			select: { id: true }
		});
		return found !== null;
	}

	create(input: NewTransaction): Promise<TransactionRecord> {
		const { now, ...rest } = input;
		return this.db.transaction.create({
			data: { ...rest, status: 'PROPOSED', version: 1, createdAt: now, updatedAt: now }
		});
	}

	update(id: string, change: TransactionChange): Promise<TransactionRecord> {
		return this.db.transaction.update({
			where: { id },
			data: { ...change, version: { increment: 1 }, updatedAt: new Date() }
		});
	}

	async findOverdueIds(input: {
		scheduledBefore: Date;
		proposedBefore: Date;
	}): Promise<{ agreed: string[]; proposals: string[] }> {
		const [agreed, proposals] = await Promise.all([
			this.db.exchangeArrangement.findMany({
				where: {
					status: 'ACCEPTED',
					scheduledAt: { lt: input.scheduledBefore },
					transaction: { status: 'AGREED' }
				},
				select: { transactionId: true }
			}),
			this.db.exchangeArrangement.findMany({
				where: {
					status: 'PROPOSED',
					scheduledAt: { lt: input.proposedBefore },
					transaction: { status: { in: ['PROPOSED', 'AGREED'] } }
				},
				select: { transactionId: true }
			})
		]);
		return {
			agreed: [...new Set(agreed.map((a) => a.transactionId))],
			proposals: [...new Set(proposals.map((a) => a.transactionId))]
		};
	}
}

@Injectable()
export class PrismaArrangementRepository extends PrismaRepository implements ArrangementRepository {
	findById(id: string): Promise<ArrangementRecord | null> {
		return this.db.exchangeArrangement.findUnique({ where: { id } });
	}

	findByTransactions(transactionIds: readonly string[]): Promise<ArrangementRecord[]> {
		if (transactionIds.length === 0) return Promise.resolve([]);
		return this.db.exchangeArrangement.findMany({
			where: { transactionId: { in: [...new Set(transactionIds)] } },
			orderBy: [{ createdAt: 'asc' }, { id: 'asc' }]
		});
	}

	create(input: NewArrangement): Promise<ArrangementRecord> {
		const { now, ...rest } = input;
		return this.db.exchangeArrangement.create({
			data: { ...rest, status: 'PROPOSED', createdAt: now }
		});
	}

	decide(id: string, status: ArrangementStatus, decidedAt: Date): Promise<ArrangementRecord> {
		return this.db.exchangeArrangement.update({ where: { id }, data: { status, decidedAt } });
	}

	async decideAll(
		transactionId: string,
		from: readonly ArrangementStatus[],
		to: ArrangementStatus,
		decidedAt: Date
	): Promise<number> {
		const result = await this.db.exchangeArrangement.updateMany({
			where: { transactionId, status: { in: [...from] } },
			data: { status: to, decidedAt }
		});
		return result.count;
	}
}
