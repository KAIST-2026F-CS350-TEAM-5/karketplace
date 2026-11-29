import { Injectable, Module, type INestApplicationContext } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { ClsPluginTransactional } from '@nestjs-cls/transactional';
import { TransactionalAdapterPrisma } from '@nestjs-cls/transactional-adapter-prisma';
import { ClsModule } from 'nestjs-cls';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { EventBus } from '../../src/common/events/event-bus.js';
import { Transactional } from '../../src/common/persistence/transactional.js';

/** What happened, in order: the fake database's begin/commit/rollback and the handlers' calls. */
let timeline: string[] = [];

/** Stands in for `PrismaService`: `$transaction` is all the transaction plugin calls. */
class FakePrisma {
	async $transaction<T>(fn: (tx: unknown) => Promise<T>): Promise<T> {
		timeline.push('begin');
		try {
			const result = await fn(this);
			timeline.push('commit');
			return result;
		} catch (error) {
			timeline.push('rollback');
			throw error;
		}
	}
}

@Module({ providers: [FakePrisma], exports: [FakePrisma] })
class FakePrismaModule {}

@Injectable()
class Listings {
	constructor(private readonly events: EventBus) {}

	async touch(listingId: string): Promise<void> {
		await this.events.publish('listing.changed', { listingId, ownerId: 'owner-1' });
		timeline.push(`published ${listingId}`);
	}

	@Transactional()
	async update(listingId: string): Promise<string> {
		await this.touch(listingId);
		return listingId;
	}

	@Transactional()
	async updateThenFail(listingId: string): Promise<void> {
		await this.touch(listingId);
		throw new Error('the listing changed in the meantime');
	}

	/** An outer use case that calls another `@Transactional()` method. */
	@Transactional()
	async updateTwo(first: string, second: string): Promise<void> {
		await this.update(first);
		timeline.push(`inner ${first} returned`);
		await this.update(second);
	}
}

@Module({
	imports: [
		FakePrismaModule,
		ClsModule.forRoot({
			global: true,
			plugins: [
				new ClsPluginTransactional({
					imports: [FakePrismaModule],
					adapter: new TransactionalAdapterPrisma({ prismaInjectionToken: FakePrisma })
				})
			]
		})
	],
	providers: [EventBus, Listings]
})
class EventsTestModule {}

let app: INestApplicationContext;
let bus: EventBus;
let listings: Listings;

beforeEach(async () => {
	timeline = [];
	app = await NestFactory.createApplicationContext(EventsTestModule, {
		logger: false,
		abortOnError: false
	});
	bus = app.get(EventBus);
	listings = app.get(Listings);
	bus.subscribe('listing.changed', (event) => {
		timeline.push(`delivered ${event.payload.listingId}`);
	});
});

afterEach(async () => {
	await app.close();
});

describe('NFR-QUAL-06: domain events are delivered after commit and dropped on rollback', () => {
	it('delivers an event published outside a transaction at once', async () => {
		await listings.touch('listing-1');

		expect(timeline).toEqual(['delivered listing-1', 'published listing-1']);
	});

	it('holds an event published inside @Transactional() until the transaction commits', async () => {
		const result = await listings.update('listing-1');

		expect(result).toBe('listing-1');
		expect(timeline).toEqual(['begin', 'published listing-1', 'commit', 'delivered listing-1']);
	});

	it('drops the events of a transaction that rolls back', async () => {
		await expect(listings.updateThenFail('listing-1')).rejects.toThrow(
			'the listing changed in the meantime'
		);

		expect(timeline).toEqual(['begin', 'published listing-1', 'rollback']);
	});

	it('does not carry dropped events into the next transaction', async () => {
		await expect(listings.updateThenFail('listing-1')).rejects.toThrow();
		await listings.update('listing-2');

		expect(timeline.filter((entry) => entry.startsWith('delivered'))).toEqual([
			'delivered listing-2'
		]);
	});

	it('lets a nested @Transactional() join the outer transaction and wait for its commit', async () => {
		await listings.updateTwo('listing-1', 'listing-2');

		expect(timeline).toEqual([
			'begin',
			'published listing-1',
			'inner listing-1 returned',
			'published listing-2',
			'commit',
			'delivered listing-1',
			'delivered listing-2'
		]);
	});

	it('keeps delivering when one handler fails, and the caller still succeeds', async () => {
		bus.subscribe('listing.changed', () => {
			throw new Error('notification store unavailable');
		});
		bus.subscribe('listing.changed', async (event) => {
			timeline.push(`second handler ${event.payload.listingId}`);
		});

		await expect(listings.update('listing-1')).resolves.toBe('listing-1');

		expect(timeline).toEqual([
			'begin',
			'published listing-1',
			'commit',
			'delivered listing-1',
			'second handler listing-1'
		]);
	});

	it('hands every event to a catch-all subscriber, with its name, payload and time', async () => {
		const seen: unknown[] = [];
		bus.subscribeAll((event) => {
			seen.push(event);
		});

		await listings.touch('listing-1');
		await bus.publish('review.created', {
			reviewId: 'review-1',
			transactionId: 'transaction-1',
			reviewerId: 'user-1',
			revieweeId: 'user-2'
		});

		expect(seen).toEqual([
			{
				name: 'listing.changed',
				payload: { listingId: 'listing-1', ownerId: 'owner-1' },
				occurredAt: expect.any(Date)
			},
			{
				name: 'review.created',
				payload: {
					reviewId: 'review-1',
					transactionId: 'transaction-1',
					reviewerId: 'user-1',
					revieweeId: 'user-2'
				},
				occurredAt: expect.any(Date)
			}
		]);
	});
});
