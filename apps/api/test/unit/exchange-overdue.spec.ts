/**
 * The overdue exchange job (`ExchangeOverdueService.cancelOverdue`) as the jobs module runs it,
 * over in-memory transactions and arrangements. The listing release, the system messages and the
 * notifications go through the real `ExchangeCancellations`; the listing and message services are
 * recording stand-ins.
 */
import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ArrangementStatus, TransactionStatus } from '@karketplace/contracts';
import { MessageService } from '../../src/modules/conversations/message.service.js';
import { ExchangeCancellations } from '../../src/modules/exchange/exchange-cancellations.js';
import { ExchangeOverdueService } from '../../src/modules/exchange/exchange-overdue.service.js';
import { CANCEL_REASONS, SYSTEM_MESSAGES } from '../../src/modules/exchange/exchange.policy.js';
import {
	ArrangementRepository,
	TransactionRepository,
	type ArrangementRecord,
	type NewArrangement,
	type NewTransaction,
	type TransactionChange,
	type TransactionRecord
} from '../../src/modules/exchange/transaction.repository.js';
import { ListingStateService } from '../../src/modules/listings/listing-state.service.js';
import { MemoryPrisma, startMemoryApp, type MemoryApp } from './support/memory-app.js';

const HOUR = 60 * 60 * 1000;
const NOW = new Date('2026-12-03T12:00:00.000Z');
const ago = (hours: number) => new Date(NOW.getTime() - hours * HOUR);

class Database extends MemoryPrisma {}

/** `ArrangementRepository` over an array. */
class MemoryArrangements extends ArrangementRepository {
	readonly rows: ArrangementRecord[] = [];

	async findById(id: string) {
		return this.rows.find((a) => a.id === id) ?? null;
	}

	async findByTransactions(ids: readonly string[]) {
		return this.rows
			.filter((a) => ids.includes(a.transactionId))
			.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
	}

	async create(input: NewArrangement) {
		const row: ArrangementRecord = {
			id: randomUUID(),
			transactionId: input.transactionId,
			proposedById: input.proposedById,
			scheduledAt: input.scheduledAt,
			location: input.location,
			note: input.note,
			status: 'PROPOSED',
			supersedesId: input.supersedesId,
			createdAt: input.now,
			decidedAt: null
		};
		this.rows.push(row);
		return row;
	}

	async decide(id: string, status: ArrangementStatus, decidedAt: Date) {
		const row = this.rows.find((a) => a.id === id)!;
		Object.assign(row, { status, decidedAt });
		return row;
	}

	async decideAll(
		transactionId: string,
		from: readonly ArrangementStatus[],
		to: ArrangementStatus,
		decidedAt: Date
	) {
		const moved = this.rows.filter(
			(a) => a.transactionId === transactionId && from.includes(a.status)
		);
		for (const row of moved) Object.assign(row, { status: to, decidedAt });
		return moved.length;
	}
}

/**
 * `TransactionRepository` over an array. `findOverdueIds` selects as the Prisma query documents
 * it; the locks only record their order.
 */
class MemoryTransactions extends TransactionRepository {
	readonly rows: TransactionRecord[] = [];
	readonly locks: string[] = [];

	constructor(private readonly arrangements: MemoryArrangements) {
		super();
	}

	async lockListing(listingId: string) {
		this.locks.push(`listing:${listingId}`);
	}

	async lockById(id: string) {
		this.locks.push(`transaction:${id}`);
		return this.findById(id);
	}

	async findById(id: string) {
		const row = this.rows.find((t) => t.id === id);
		return row ? { ...row } : null;
	}

	async findManyByIds(ids: readonly string[]) {
		return this.rows.filter((t) => ids.includes(t.id));
	}

	async findActiveByConversation(conversationId: string) {
		return (
			this.rows.find(
				(t) =>
					t.conversationId === conversationId && (t.status === 'PROPOSED' || t.status === 'AGREED')
			) ?? null
		);
	}

	async findLatestByConversation(conversationId: string) {
		return this.rows.findLast((t) => t.conversationId === conversationId) ?? null;
	}

	async findByListing(listingId: string, statuses?: readonly TransactionStatus[]) {
		return this.rows.filter(
			(t) => t.listingId === listingId && (!statuses || statuses.includes(t.status))
		);
	}

	async findByUser(userId: string) {
		return this.rows.filter((t) => t.providerId === userId || t.receiverId === userId);
	}

	async findAgreedByListings(listingIds: readonly string[]) {
		return new Map(
			this.rows
				.filter((t) => t.status === 'AGREED' && listingIds.includes(t.listingId))
				.map((t) => [t.listingId, t] as const)
		);
	}

	async existsAgreed(listingId: string) {
		return this.rows.some((t) => t.listingId === listingId && t.status === 'AGREED');
	}

	async create(input: NewTransaction) {
		const row: TransactionRecord = {
			id: randomUUID(),
			conversationId: input.conversationId,
			listingId: input.listingId,
			providerId: input.providerId,
			receiverId: input.receiverId,
			status: 'PROPOSED',
			version: 1,
			agreedAt: null,
			providerConfirmedAt: null,
			receiverConfirmedAt: null,
			completedAt: null,
			canceledAt: null,
			canceledById: null,
			cancelReason: null,
			createdAt: input.now,
			updatedAt: input.now
		};
		this.rows.push(row);
		return row;
	}

	async update(id: string, change: TransactionChange) {
		const row = this.rows.find((t) => t.id === id)!;
		Object.assign(row, change, { version: row.version + 1, updatedAt: new Date() });
		return { ...row };
	}

	async findOverdueIds(input: { scheduledBefore: Date; proposedBefore: Date }) {
		const of = (status: ArrangementStatus, before: Date, tx: TransactionRecord) =>
			this.arrangements.rows.some(
				(a) => a.transactionId === tx.id && a.status === status && a.scheduledAt < before
			);
		return {
			agreed: this.rows
				.filter((t) => t.status === 'AGREED' && of('ACCEPTED', input.scheduledBefore, t))
				.map((t) => t.id),
			proposals: this.rows
				.filter(
					(t) =>
						(t.status === 'PROPOSED' || t.status === 'AGREED') &&
						of('PROPOSED', input.proposedBefore, t)
				)
				.map((t) => t.id)
		};
	}
}

/** Records the releases asked for; every release makes the listing AVAILABLE. */
class RecordingListingState {
	readonly released: string[] = [];

	async release(listingId: string) {
		this.released.push(listingId);
		return { id: listingId, status: 'AVAILABLE' };
	}
}

/** Records the system messages posted, by conversation. */
class RecordingMessages {
	readonly posted: { conversationId: string; body: string }[] = [];

	async postSystemMessage(conversationId: string, body: string) {
		this.posted.push({ conversationId, body });
	}
}

let app: MemoryApp;
let transactions: MemoryTransactions;
let arrangements: MemoryArrangements;
let listingState: RecordingListingState;
let messages: RecordingMessages;
let overdue: ExchangeOverdueService;

beforeEach(async () => {
	arrangements = new MemoryArrangements();
	transactions = new MemoryTransactions(arrangements);
	listingState = new RecordingListingState();
	messages = new RecordingMessages();
	app = await startMemoryApp(new Database(), [
		{ provide: TransactionRepository, useValue: transactions },
		{ provide: ArrangementRepository, useValue: arrangements },
		{ provide: ListingStateService, useValue: listingState },
		{ provide: MessageService, useValue: messages },
		ExchangeCancellations,
		ExchangeOverdueService
	]);
	overdue = app.get(ExchangeOverdueService);
});

afterEach(() => app.close());

/** A transaction with one arrangement per entry, created in order. */
async function exchange(
	status: TransactionStatus,
	...entries: { status: ArrangementStatus; scheduledAt: Date }[]
) {
	const tx = await transactions.create({
		conversationId: randomUUID(),
		listingId: randomUUID(),
		providerId: 'provider',
		receiverId: 'receiver',
		now: ago(72)
	});
	await transactions.update(tx.id, { status });
	for (const [i, entry] of entries.entries()) {
		const arrangement = await arrangements.create({
			transactionId: tx.id,
			proposedById: 'receiver',
			scheduledAt: entry.scheduledAt,
			location: 'Main library entrance',
			note: null,
			supersedesId: null,
			now: new Date(ago(72).getTime() + i)
		});
		if (entry.status !== 'PROPOSED')
			await arrangements.decide(arrangement.id, entry.status, ago(48));
	}
	return (await transactions.findById(tx.id))!;
}

const statusOf = async (id: string) => (await transactions.findById(id))!.status;
const arrangementStatuses = (id: string) =>
	arrangements.rows.filter((a) => a.transactionId === id).map((a) => a.status);

describe('FR-TRANS-08: a reservation still open 24 hours after its meeting time is canceled', () => {
	it('cancels it as the system, releases the listing, tells both and posts why', async () => {
		const tx = await exchange('AGREED', { status: 'ACCEPTED', scheduledAt: ago(25) });

		const result = await overdue.cancelOverdue(NOW);

		expect(result).toEqual({
			agreedCanceled: 1,
			proposalsCanceled: 0,
			changesExpired: 0,
			failed: 0
		});
		const stored = (await transactions.findById(tx.id))!;
		expect(stored).toMatchObject({
			status: 'CANCELED',
			canceledById: null,
			cancelReason: CANCEL_REASONS.overdueAgreed
		});
		expect(arrangementStatuses(tx.id)).toEqual(['CANCELED']);
		expect(listingState.released).toEqual([tx.listingId]);
		expect(messages.posted).toEqual([
			{
				conversationId: tx.conversationId,
				body: CANCEL_REASONS.overdueAgreed + SYSTEM_MESSAGES.listingAvailableAgain
			}
		]);
		expect(app.events).toContainEqual(
			expect.objectContaining({
				name: 'transaction.canceled',
				payload: expect.objectContaining({
					transactionId: tx.id,
					canceledById: null,
					notifyUserIds: ['provider', 'receiver']
				})
			})
		);
	});

	it('locks the listing before the transaction', async () => {
		const tx = await exchange('AGREED', { status: 'ACCEPTED', scheduledAt: ago(25) });

		await overdue.cancelOverdue(NOW);

		expect(transactions.locks).toEqual([`listing:${tx.listingId}`, `transaction:${tx.id}`]);
	});

	it('leaves a reservation alone within 24 hours of its meeting time', async () => {
		const tx = await exchange('AGREED', { status: 'ACCEPTED', scheduledAt: ago(23) });

		const result = await overdue.cancelOverdue(NOW);

		expect(result.agreedCanceled).toBe(0);
		expect(await statusOf(tx.id)).toBe('AGREED');
		expect(listingState.released).toEqual([]);
		expect(messages.posted).toEqual([]);
	});

	it('never touches a completed or an already canceled exchange', async () => {
		const completed = await exchange('COMPLETED', { status: 'ACCEPTED', scheduledAt: ago(48) });
		const canceled = await exchange('CANCELED', { status: 'CANCELED', scheduledAt: ago(48) });

		const result = await overdue.cancelOverdue(NOW);

		expect(result).toEqual({
			agreedCanceled: 0,
			proposalsCanceled: 0,
			changesExpired: 0,
			failed: 0
		});
		expect(await statusOf(completed.id)).toBe('COMPLETED');
		expect(await statusOf(canceled.id)).toBe('CANCELED');
	});

	it('changes nothing on a second run', async () => {
		await exchange('AGREED', { status: 'ACCEPTED', scheduledAt: ago(25) });
		await overdue.cancelOverdue(NOW);
		const eventsAfterFirst = app.events.length;

		const second = await overdue.cancelOverdue(NOW);

		expect(second).toEqual({
			agreedCanceled: 0,
			proposalsCanceled: 0,
			changesExpired: 0,
			failed: 0
		});
		expect(listingState.released).toHaveLength(1);
		expect(messages.posted).toHaveLength(1);
		expect(app.events).toHaveLength(eventsAfterFirst);
	});
});

describe('FR-TRANS-08: a proposal whose meeting time passed without an answer ends', () => {
	it('cancels a first proposal with its transaction and releases nothing', async () => {
		const tx = await exchange('PROPOSED', { status: 'PROPOSED', scheduledAt: ago(1) });

		const result = await overdue.cancelOverdue(NOW);

		expect(result.proposalsCanceled).toBe(1);
		expect((await transactions.findById(tx.id))!).toMatchObject({
			status: 'CANCELED',
			cancelReason: CANCEL_REASONS.expiredProposal
		});
		expect(arrangementStatuses(tx.id)).toEqual(['CANCELED']);
		expect(listingState.released).toEqual([]);
		expect(messages.posted).toEqual([
			{ conversationId: tx.conversationId, body: CANCEL_REASONS.expiredProposal }
		]);
	});

	it('keeps a first proposal whose meeting time is still ahead', async () => {
		const tx = await exchange('PROPOSED', {
			status: 'PROPOSED',
			scheduledAt: new Date(NOW.getTime() + HOUR)
		});

		await overdue.cancelOverdue(NOW);

		expect(await statusOf(tx.id)).toBe('PROPOSED');
		expect(arrangementStatuses(tx.id)).toEqual(['PROPOSED']);
	});

	it('expires only a change proposal and keeps the reservation it would have changed', async () => {
		const tx = await exchange(
			'AGREED',
			{ status: 'ACCEPTED', scheduledAt: new Date(NOW.getTime() + 2 * HOUR) },
			{ status: 'PROPOSED', scheduledAt: ago(1) }
		);

		const result = await overdue.cancelOverdue(NOW);

		expect(result.changesExpired).toBe(1);
		expect(await statusOf(tx.id)).toBe('AGREED');
		expect(arrangementStatuses(tx.id)).toEqual(['ACCEPTED', 'CANCELED']);
		expect(listingState.released).toEqual([]);
		expect(messages.posted).toEqual([
			{ conversationId: tx.conversationId, body: SYSTEM_MESSAGES.changeExpired }
		]);
		expect(app.events).toContainEqual(
			expect.objectContaining({
				name: 'exchange.expired',
				payload: expect.objectContaining({
					transactionId: tx.id,
					participantIds: ['provider', 'receiver']
				})
			})
		);
	});
});

describe('SDD 5.8.1: one failing exchange does not stop the overdue job', () => {
	it('counts the failure, logs it and still handles the others', async () => {
		const broken = await exchange('AGREED', { status: 'ACCEPTED', scheduledAt: ago(30) });
		const fine = await exchange('AGREED', { status: 'ACCEPTED', scheduledAt: ago(30) });
		const release = listingState.release.bind(listingState);
		listingState.release = async (listingId: string) => {
			if (listingId === broken.listingId) throw new Error('listing row is gone');
			return release(listingId);
		};

		const result = await overdue.cancelOverdue(NOW);

		expect(result).toMatchObject({ agreedCanceled: 1, failed: 1 });
		expect(await statusOf(fine.id)).toBe('CANCELED');
		expect(listingState.released).toEqual([fine.listingId]);
	});
});
