/**
 * `@Transactional()` for application-service methods: one database transaction around the method,
 * shared by every repository it calls (they use `this.db`, see `PrismaRepository`), and domain
 * events published inside it delivered only after commit (dropped on rollback).
 *
 *   @Transactional()
 *   async removeListing(actorId: string, id: string): Promise<Listing> {
 *     const listing = await this.listings.findById(id);   // same transaction
 *     ...
 *     await this.events.publish('listing.changed', { listingId: id, ownerId: actorId });
 *     return view;
 *   }
 *
 * Always import this one, never `Transactional` from `@nestjs-cls/transactional` directly (that
 * one would deliver events before commit). A nested `@Transactional()` call joins the outer
 * transaction and its events wait for the outer commit. Throw to roll back.
 */
import { Propagation, TransactionHost } from '@nestjs-cls/transactional';
import { ClsServiceManager, copyMethodMetadata } from 'nestjs-cls';
import type { DomainEvent } from '../events/domain-events.js';
import { EVENT_QUEUE, EventBus } from '../events/event-bus.js';
import type { PrismaTx } from './prisma-repository.js';

type TxOptions = NonNullable<PrismaTx['defaultTxOptions']>;

export function Transactional(options?: TxOptions): MethodDecorator {
	return (_target, _key, descriptor: PropertyDescriptor) => {
		const original = descriptor.value as (...args: unknown[]) => Promise<unknown>;
		descriptor.value = function transactional(this: unknown, ...args: unknown[]) {
			const host = TransactionHost.getInstance<PrismaTx>();
			const run = () => original.apply(this, args);
			const cls = ClsServiceManager.getClsService();
			if (cls.isActive() && host.isTransactionActive()) {
				return host.withTransaction(Propagation.Required, run);
			}
			return cls.run({ ifNested: 'inherit' }, async () => {
				const queue: DomainEvent[] = [];
				cls.set(EVENT_QUEUE, queue);
				let result: unknown;
				try {
					result = options
						? await host.withTransaction(Propagation.Required, options, run)
						: await host.withTransaction(Propagation.Required, run);
				} catch (error) {
					queue.length = 0;
					throw error;
				} finally {
					cls.set(EVENT_QUEUE, undefined);
				}
				await EventBus.current().deliver(queue);
				return result;
			});
		};
		copyMethodMetadata(original, descriptor.value as typeof original);
	};
}
