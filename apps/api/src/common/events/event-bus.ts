/**
 * In-process domain event bus with after-commit delivery.
 *
 * - `publish` inside a `@Transactional()` method (from `common/persistence/transactional.ts`)
 *   queues the event; the queue is delivered after the outermost transaction commits and dropped
 *   if it rolls back. Outside a transaction, `publish` delivers immediately.
 * - Delivery awaits every handler in subscription order; a failing handler is logged and does not
 *   affect the others or the request (the data change is already committed).
 * - Handlers subscribe in `onModuleInit`: `this.events.subscribe('review.created', (e) => ...)`.
 *   A handler that writes uses its own `@Transactional()` service method.
 */
import { Injectable, Logger } from '@nestjs/common';
import { TransactionHost } from '@nestjs-cls/transactional';
import { ClsServiceManager } from 'nestjs-cls';
import type { DomainEvent, DomainEventMap, DomainEventName } from './domain-events.js';

export type DomainEventHandler<N extends DomainEventName> = (event: DomainEvent<N>) => unknown;
type AnyHandler = (event: DomainEvent) => unknown;

/** CLS key of the queue owned by the outermost running `@Transactional()` method. */
export const EVENT_QUEUE = 'karketplace:eventQueue';

@Injectable()
export class EventBus {
	private static instance: EventBus | undefined;
	private readonly logger = new Logger('EventBus');
	private readonly handlers = new Map<DomainEventName, AnyHandler[]>();
	private readonly wildcard: AnyHandler[] = [];

	constructor() {
		EventBus.instance = this;
	}

	/** For `@Transactional()`, which runs outside DI. */
	static current(): EventBus {
		if (!EventBus.instance) throw new Error('EventBus is not initialised');
		return EventBus.instance;
	}

	subscribe<N extends DomainEventName>(name: N, handler: DomainEventHandler<N>): void {
		const list = this.handlers.get(name) ?? [];
		list.push(handler as AnyHandler);
		this.handlers.set(name, list);
	}

	/** Every event (logging, metrics). */
	subscribeAll(handler: (event: DomainEvent) => unknown): void {
		this.wildcard.push(handler);
	}

	/**
	 * Announce a change. Deferred until commit inside `@Transactional()`, immediate otherwise.
	 * Returns when the event is queued or, if immediate, delivered.
	 */
	async publish<N extends DomainEventName>(name: N, payload: DomainEventMap[N]): Promise<void> {
		const event = { name, payload, occurredAt: new Date() } as DomainEvent;
		const cls = ClsServiceManager.getClsService();
		const queue = cls.isActive() ? cls.get<DomainEvent[] | undefined>(EVENT_QUEUE) : undefined;
		if (queue) {
			queue.push(event);
			return;
		}
		if (cls.isActive() && TransactionHost.getInstance().isTransactionActive()) {
			this.logger.warn(
				`"${name}" published inside a transaction not opened by common @Transactional(); delivering now`
			);
		}
		await this.deliver([event]);
	}

	/** Deliver events in order. Called by `@Transactional()` after commit. */
	async deliver(events: readonly DomainEvent[]): Promise<void> {
		for (const event of events) {
			for (const handler of [...this.wildcard, ...(this.handlers.get(event.name) ?? [])]) {
				try {
					await handler(event);
				} catch (error) {
					this.logger.error(
						`Handler for "${event.name}" failed`,
						error instanceof Error ? error.stack : String(error)
					);
				}
			}
		}
	}
}
