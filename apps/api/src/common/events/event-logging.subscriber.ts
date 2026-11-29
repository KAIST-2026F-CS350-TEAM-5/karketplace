import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { EventBus } from './event-bus.js';

/** Logs every delivered domain event (payloads hold ids only; see `domain-events.ts`). */
@Injectable()
export class EventLoggingSubscriber implements OnModuleInit {
	private readonly logger = new Logger('DomainEvent');

	constructor(private readonly events: EventBus) {}

	onModuleInit(): void {
		this.events.subscribeAll((event) => {
			this.logger.log(`${event.name} ${JSON.stringify(event.payload)}`);
		});
	}
}
