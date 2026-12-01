/**
 * This replica's open sockets, by user. Delivery is local only: every replica subscribes to the
 * Valkey channel and hands each envelope to `deliver`, so the one code path covers the publishing
 * replica, the others, and other processes (`admin:grant`).
 *
 * An administrator audience uses the role checked at the handshake and refreshed on
 * `account.updated`.
 */
import { Injectable, Logger } from '@nestjs/common';
import { serializeServerEvent, type ServerEvent } from '@karketplace/contracts';
import type { WebSocket } from 'ws';
import type {
	RealtimeAudience,
	RealtimeEnvelope
} from '../../infrastructure/realtime/realtime-publisher.port.js';

/** Close codes. ≥ 4000 makes the client re-check `GET /me` before reconnecting. */
export const CLOSE = {
	signedOut: { code: 4001, reason: 'Signed out' },
	expired: { code: 4001, reason: 'Session expired' },
	passwordChanged: { code: 4001, reason: 'Password changed' },
	inbound: { code: 1008, reason: 'This socket only sends' },
	shutdown: { code: 1001, reason: 'Server shutting down' }
} as const;

export type ClientSocket = WebSocket & {
	userId: string;
	jti: string;
	isAlive: boolean;
	isAdmin: boolean;
	expiryTimer?: NodeJS.Timeout;
};

@Injectable()
export class SocketRegistry {
	private readonly logger = new Logger('Realtime');
	private readonly byUser = new Map<string, Set<ClientSocket>>();

	add(socket: ClientSocket): void {
		let set = this.byUser.get(socket.userId);
		if (!set) this.byUser.set(socket.userId, (set = new Set()));
		set.add(socket);
	}

	remove(socket: ClientSocket): void {
		const set = this.byUser.get(socket.userId);
		set?.delete(socket);
		if (set?.size === 0) this.byUser.delete(socket.userId);
	}

	socketsOf(userId: string): ReadonlySet<ClientSocket> {
		return this.byUser.get(userId) ?? new Set();
	}

	*all(): Iterable<ClientSocket> {
		for (const set of this.byUser.values()) yield* set;
	}

	get size(): number {
		let n = 0;
		for (const set of this.byUser.values()) n += set.size;
		return n;
	}

	/** Apply one envelope from the channel to the local sockets. */
	deliver(envelope: RealtimeEnvelope): void {
		switch (envelope.type) {
			case 'event':
				this.send(this.audience(envelope.audience), envelope.event);
				return;
			case 'revoke':
				for (const socket of [...this.all()].filter((s) => s.jti === envelope.jti)) {
					this.sendTo(socket, { type: 'session.revoked', reason: 'LOGOUT' });
					socket.close(CLOSE.signedOut.code, CLOSE.signedOut.reason);
				}
				return;
			case 'closeUser':
				for (const socket of [...this.socketsOf(envelope.userId)]) {
					socket.close(CLOSE.passwordChanged.code, CLOSE.passwordChanged.reason);
				}
				return;
		}
	}

	private audience(audience: RealtimeAudience): ClientSocket[] {
		if ('admins' in audience) return [...this.all()].filter((s) => s.isAdmin);
		return [...new Set(audience.userIds)].flatMap((id) => [...this.socketsOf(id)]);
	}

	private send(sockets: readonly ClientSocket[], event: ServerEvent): void {
		for (const socket of sockets) this.sendTo(socket, event);
	}

	private sendTo(socket: ClientSocket, event: ServerEvent): void {
		if (socket.readyState !== socket.OPEN) return;
		socket.send(serializeServerEvent(event), (error) => {
			if (error) this.logger.warn(`Send to user=${socket.userId} failed: ${error.message}`);
		});
	}
}
