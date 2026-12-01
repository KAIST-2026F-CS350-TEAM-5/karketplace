/**
 * Turns domain events into socket frames (`SOCKET_RULES`) and session ends into socket closes,
 * all through `RealtimePublisher` (Valkey Pub/Sub) so every replica acts on its own sockets.
 * Runs after commit; the event bus logs and isolates failures.
 */
import { Injectable, type OnModuleInit } from '@nestjs/common';
import type { DomainEventMap, DomainEventName } from '../../common/events/domain-events.js';
import { EventBus } from '../../common/events/event-bus.js';
import { RealtimePublisher } from '../../infrastructure/realtime/realtime-publisher.port.js';
import { AudienceLookups, SOCKET_RULES } from './socket-rules.js';

@Injectable()
export class SocketEventsSubscriber implements OnModuleInit {
	constructor(
		private readonly events: EventBus,
		private readonly publisher: RealtimePublisher,
		private readonly lookups: AudienceLookups
	) {}

	onModuleInit(): void {
		for (const name of Object.keys(SOCKET_RULES) as DomainEventName[]) {
			this.events.subscribe(name, (event) => this.apply(name, event.payload));
		}
		// Logout: `session.revoked` to that session's sockets, then close them (every replica).
		this.events.subscribe('session.revoked', ({ payload }) =>
			this.publisher.revokeSession(payload.jti)
		);
		// Password reset: every earlier token is void, so close all of the user's sockets.
		this.events.subscribe('user.passwordReset', ({ payload }) =>
			this.publisher.closeUserSockets(payload.userId)
		);
	}

	private async apply<N extends DomainEventName>(
		name: N,
		payload: DomainEventMap[N]
	): Promise<void> {
		const rule = SOCKET_RULES[name];
		if (!rule) return;
		for (const delivery of await rule(payload, this.lookups)) {
			if ('userIds' in delivery.to && delivery.to.userIds.length === 0) continue;
			await this.publisher.publish(delivery.to, delivery.event);
		}
	}
}
