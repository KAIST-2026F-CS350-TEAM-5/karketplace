import { Inject, Injectable } from '@nestjs/common';
import type { ServerEvent } from '@karketplace/contracts';
import type { Valkey } from 'iovalkey';
import { VALKEY } from '../valkey/valkey.providers.js';
import {
	REALTIME_CHANNEL,
	RealtimePublisher,
	type RealtimeAudience,
	type RealtimeEnvelope
} from './realtime-publisher.port.js';

@Injectable()
export class ValkeyRealtimePublisher extends RealtimePublisher {
	constructor(@Inject(VALKEY) private readonly valkey: Valkey) {
		super();
	}

	async publish(audience: RealtimeAudience, event: ServerEvent): Promise<void> {
		await this.send({ type: 'event', audience, event });
	}

	async revokeSession(jti: string): Promise<void> {
		await this.send({ type: 'revoke', jti });
	}

	async closeUserSockets(userId: string): Promise<void> {
		await this.send({ type: 'closeUser', userId });
	}

	private async send(envelope: RealtimeEnvelope): Promise<void> {
		await this.valkey.publish(REALTIME_CHANNEL, JSON.stringify(envelope));
	}
}
