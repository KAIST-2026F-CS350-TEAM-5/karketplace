/**
 * `ReviewsService` as the app wires it, over an in-memory review repository that keeps the
 * database's rule (one review per reviewer and transaction, deleted ones included). The
 * transaction, user and restriction services are stand-ins.
 */
import { randomUUID } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { TransactionStatus } from '@karketplace/contracts';
import type { Principal } from '../../src/common/auth/auth.decorators.js';
import { notFound, restricted } from '../../src/common/errors/app-error.js';
import type { Page } from '../../src/common/persistence/pagination.js';
import { ExchangeQueryService } from '../../src/modules/exchange/exchange-query.service.js';
import {
	ReviewRepository,
	type NewReview,
	type RatingTotals,
	type ReviewRecord,
	type ReviewWithTitle
} from '../../src/modules/reviews/review.repository.js';
import { REVIEW_MESSAGES } from '../../src/modules/reviews/reviews.policy.js';
import { ReviewsService } from '../../src/modules/reviews/reviews.service.js';
import { RestrictionPolicy } from '../../src/modules/users/restriction-policy.service.js';
import { UsersService } from '../../src/modules/users/users.service.js';
import { failure, MemoryPrisma, startMemoryApp, type MemoryApp } from './support/memory-app.js';

class Database extends MemoryPrisma {}

/** A unique violation as the Prisma driver adapter reports it. */
const uniqueViolation = () =>
	Object.assign(new Error('Unique constraint failed'), { code: 'P2002' });

/**
 * `ReviewRepository` over an array. `create` refuses a second row for the same transaction and
 * reviewer, as the unique index does; `reviewedBy` counts soft-deleted rows too.
 */
class MemoryReviews extends ReviewRepository {
	readonly rows: ReviewRecord[] = [];

	async findLive(id: string) {
		return this.rows.find((r) => r.id === id && !r.deletedAt) ?? null;
	}

	async findWithTitle(id: string): Promise<ReviewWithTitle | null> {
		const row = this.rows.find((r) => r.id === id);
		return row ? { ...row, listingTitle: 'Electric kettle, 1 L' } : null;
	}

	async create(input: NewReview) {
		if (
			this.rows.some(
				(r) => r.transactionId === input.transactionId && r.reviewerId === input.reviewerId
			)
		) {
			throw uniqueViolation();
		}
		const row: ReviewRecord = {
			id: randomUUID(),
			...input,
			createdAt: new Date(),
			deletedAt: null
		};
		this.rows.push(row);
		return row;
	}

	async softDelete(id: string, at: Date) {
		this.rows.find((r) => r.id === id)!.deletedAt = at;
	}

	async pageForReviewee(revieweeId: string): Promise<Page<ReviewWithTitle>> {
		const items = this.rows
			.filter((r) => r.revieweeId === revieweeId && !r.deletedAt)
			.map((r) => ({ ...r, listingTitle: 'Electric kettle, 1 L' }));
		return { items, nextCursor: null };
	}

	async findByTransactions(ids: readonly string[]) {
		return this.rows
			.filter((r) => ids.includes(r.transactionId) && !r.deletedAt)
			.map((r) => ({ ...r, listingTitle: 'Electric kettle, 1 L' }));
	}

	async reviewedBy(reviewerId: string, ids: readonly string[]) {
		return new Set(
			this.rows
				.filter((r) => r.reviewerId === reviewerId && ids.includes(r.transactionId))
				.map((r) => r.transactionId)
		);
	}

	async ratingTotals(): Promise<RatingTotals[]> {
		return [];
	}

	async purgeDeletedBefore(before: Date) {
		const gone = this.rows.filter((r) => r.deletedAt && r.deletedAt < before);
		for (const row of gone) this.rows.splice(this.rows.indexOf(row), 1);
		return gone.length;
	}
}

interface Exchange {
	id: string;
	status: TransactionStatus;
	providerId: string;
	receiverId: string;
}

/** `getForParticipant` over a map, NOT_FOUND for anyone outside the exchange. */
class ExchangesStandIn {
	readonly rows = new Map<string, Exchange>();

	async getForParticipant(id: string, userId: string) {
		const tx = this.rows.get(id);
		if (!tx || (tx.providerId !== userId && tx.receiverId !== userId)) {
			throw notFound('This exchange does not exist or you are not a participant.');
		}
		return tx;
	}
}

/** Lets everyone through except the user ids in `blocked`. */
class RestrictionsStandIn {
	readonly blocked = new Set<string>();

	async assertAllowed(userId: string) {
		if (this.blocked.has(userId)) throw restricted('Your account cannot write reviews right now.');
	}
}

const usersStandIn = {
	async summaries(ids: readonly string[]) {
		return new Map(ids.map((id) => [id, { id, displayName: id }]));
	}
};

const principal = (id: string): Principal => ({
	id,
	role: 'STUDENT',
	displayName: id,
	isAdmin: false
});

const seller = principal('seller');
const buyer = principal('buyer');
const stranger = principal('stranger');

let app: MemoryApp;
let reviews: MemoryReviews;
let exchanges: ExchangesStandIn;
let restrictions: RestrictionsStandIn;
let service: ReviewsService;

beforeEach(async () => {
	reviews = new MemoryReviews();
	exchanges = new ExchangesStandIn();
	restrictions = new RestrictionsStandIn();
	app = await startMemoryApp(new Database(), [
		{ provide: ReviewRepository, useValue: reviews },
		{ provide: ExchangeQueryService, useValue: exchanges },
		{ provide: UsersService, useValue: usersStandIn },
		{ provide: RestrictionPolicy, useValue: restrictions },
		ReviewsService
	]);
	service = app.get(ReviewsService);
});

afterEach(() => app.close());

function exchange(status: TransactionStatus): Exchange {
	const tx = { id: randomUUID(), status, providerId: seller.id, receiverId: buyer.id };
	exchanges.rows.set(tx.id, tx);
	return tx;
}

describe('FR-REV-04: each participant reviews a completed exchange once', () => {
	it('lets both participants review, each about the other', async () => {
		const tx = exchange('COMPLETED');

		const byBuyer = await service.create(buyer, tx.id, { rating: 5, comment: 'Very friendly!' });
		const bySeller = await service.create(seller, tx.id, { rating: 4, comment: null });

		expect(byBuyer).toMatchObject({
			transactionId: tx.id,
			reviewer: { id: buyer.id },
			reviewee: { id: seller.id },
			revieweeRole: 'SELLER',
			rating: 5,
			comment: 'Very friendly!'
		});
		expect(bySeller).toMatchObject({
			reviewee: { id: buyer.id },
			revieweeRole: 'BUYER',
			comment: null
		});
		expect(reviews.rows).toHaveLength(2);
		expect(app.events.filter((e) => e.name === 'review.created')).toHaveLength(2);
	});

	it('refuses a second review of the same exchange by the same participant', async () => {
		const tx = exchange('COMPLETED');
		await service.create(buyer, tx.id, { rating: 5, comment: null });

		expect(await failure(service.create(buyer, tx.id, { rating: 1, comment: null }))).toMatchObject(
			{
				code: 'CONFLICT',
				message: REVIEW_MESSAGES.alreadyReviewed
			}
		);
		expect(reviews.rows).toHaveLength(1);
		expect(reviews.rows[0]!.rating).toBe(5);
	});

	it('does not let a deleted review be written again (no edit by delete and recreate)', async () => {
		const tx = exchange('COMPLETED');
		const first = await service.create(buyer, tx.id, { rating: 2, comment: null });
		await service.delete(buyer, first.id);

		expect(await failure(service.create(buyer, tx.id, { rating: 5, comment: null }))).toMatchObject(
			{
				code: 'CONFLICT',
				message: REVIEW_MESSAGES.alreadyReviewed
			}
		);
	});

	it('answers CONFLICT when a concurrent review wins the unique index', async () => {
		const tx = exchange('COMPLETED');
		reviews.reviewedBy = async () => new Set();
		await service.create(buyer, tx.id, { rating: 5, comment: null });

		expect(await failure(service.create(buyer, tx.id, { rating: 3, comment: null }))).toMatchObject(
			{
				code: 'CONFLICT',
				message: REVIEW_MESSAGES.alreadyReviewed
			}
		);
		expect(reviews.rows).toHaveLength(1);
	});
});

describe('BR-06: a review needs a completed exchange the reviewer took part in', () => {
	it('refuses an exchange that is not completed', async () => {
		for (const status of ['PROPOSED', 'AGREED', 'CANCELED'] as const) {
			const tx = exchange(status);
			expect(
				await failure(service.create(buyer, tx.id, { rating: 5, comment: null })),
				status
			).toMatchObject({
				code: 'FORBIDDEN',
				message: REVIEW_MESSAGES.notCompleted
			});
		}
		expect(reviews.rows).toEqual([]);
	});

	it('answers NOT_FOUND to someone outside the exchange', async () => {
		const tx = exchange('COMPLETED');

		expect(
			await failure(service.create(stranger, tx.id, { rating: 1, comment: null }))
		).toMatchObject({
			code: 'NOT_FOUND'
		});
		expect(reviews.rows).toEqual([]);
	});

	it('refuses a participant whose account may not review', async () => {
		const tx = exchange('COMPLETED');
		restrictions.blocked.add(buyer.id);

		expect(await failure(service.create(buyer, tx.id, { rating: 5, comment: null }))).toMatchObject(
			{
				code: 'RESTRICTED'
			}
		);
		expect(reviews.rows).toEqual([]);
	});
});

describe('FR-REV-06: only the reviewer deletes a review, and it stops showing at once', () => {
	it('hides a deleted review from the profile list', async () => {
		const tx = exchange('COMPLETED');
		const review = await service.create(buyer, tx.id, { rating: 5, comment: null });

		await service.delete(buyer, review.id);

		expect((await service.listAbout(seller.id, 20, undefined)).items).toEqual([]);
	});

	it('refuses anyone else and a review already deleted', async () => {
		const tx = exchange('COMPLETED');
		const review = await service.create(buyer, tx.id, { rating: 5, comment: null });

		expect(await failure(service.delete(seller, review.id))).toMatchObject({
			code: 'FORBIDDEN',
			message: REVIEW_MESSAGES.notReviewer
		});
		await service.delete(buyer, review.id);
		expect(await failure(service.delete(buyer, review.id))).toMatchObject({
			code: 'NOT_FOUND',
			message: REVIEW_MESSAGES.notFound
		});
	});
});
