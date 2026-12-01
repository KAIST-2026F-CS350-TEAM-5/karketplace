/**
 * `/ws` on the HTTP port. The handshake (Origin + session cookie) is checked before this runs, in
 * `RealtimeWsAdapter.verifyClient`, which leaves `req.principal`. Here: register the socket, ping
 * every 30 s and terminate sockets that missed a pong, close each socket when its token expires,
 * close on any inbound frame (the socket is server-to-client only), and deliver every envelope
 * from the Valkey channel to the local sockets (`SocketRegistry`).
 */
import { Inject, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import {
	WebSocketGateway,
	type OnGatewayConnection,
	type OnGatewayDisconnect
} from '@nestjs/websockets';
import type { Valkey } from 'iovalkey';
import type { WebSocket } from 'ws';
import {
	REALTIME_CHANNEL,
	type RealtimeEnvelope
} from '../../infrastructure/realtime/realtime-publisher.port.js';
import { VALKEY_SUB } from '../../infrastructure/valkey/valkey.providers.js';
import { UsersService } from '../users/users.service.js';
import { CLOSE, SocketRegistry, type ClientSocket } from './socket-registry.js';
import type { WsRequest } from './ws-handshake.js';

const HEARTBEAT_MS = 30_000;
/** setTimeout's ceiling (~24.8 days); a 30-day token re-arms its timer once. */
const MAX_TIMER_MS = 2 ** 31 - 1;

@WebSocketGateway({ path: '/ws', maxPayload: 4096 })
export class RealtimeGateway
	implements OnGatewayConnection, OnGatewayDisconnect, OnModuleInit, OnModuleDestroy
{
	private readonly logger = new Logger('Realtime');
	private heartbeat?: NodeJS.Timeout;
	private readonly onChannelMessage = (channel: string, raw: string) => {
		if (channel === REALTIME_CHANNEL) this.receive(raw);
	};

	constructor(
		private readonly registry: SocketRegistry,
		private readonly users: UsersService,
		@Inject(VALKEY_SUB) private readonly subscriber: Valkey
	) {}

	async onModuleInit(): Promise<void> {
		this.subscriber.on('message', this.onChannelMessage);
		await this.subscriber.subscribe(REALTIME_CHANNEL);
		this.heartbeat = setInterval(() => this.beat(), HEARTBEAT_MS);
		this.heartbeat.unref();
	}

	onModuleDestroy(): void {
		clearInterval(this.heartbeat);
		this.subscriber.off('message', this.onChannelMessage);
		for (const socket of [...this.registry.all()]) {
			socket.close(CLOSE.shutdown.code, CLOSE.shutdown.reason);
		}
	}

	handleConnection(client: WebSocket, req: WsRequest): void {
		const principal = req.principal;
		if (!principal) {
			client.terminate();
			return;
		}
		const socket = Object.assign(client, {
			userId: principal.userId,
			jti: principal.jti,
			isAlive: true,
			isAdmin: principal.isAdmin
		}) as ClientSocket;
		socket.on('pong', () => {
			socket.isAlive = true;
		});
		socket.on('message', () => socket.close(CLOSE.inbound.code, CLOSE.inbound.reason));
		socket.on('error', () => socket.terminate());
		this.armExpiry(socket, principal.exp * 1000);
		this.registry.add(socket);
	}

	handleDisconnect(client: WebSocket): void {
		const socket = client as ClientSocket;
		clearTimeout(socket.expiryTimer);
		if (socket.userId) this.registry.remove(socket);
	}

	private receive(raw: string): void {
		let envelope: RealtimeEnvelope;
		try {
			envelope = JSON.parse(raw) as RealtimeEnvelope;
		} catch {
			this.logger.warn('Ignored a malformed realtime envelope');
			return;
		}
		this.registry.deliver(envelope);
		// A role grant sends `account.updated`; re-read the role so admin audiences stay right.
		if (
			envelope.type === 'event' &&
			envelope.event.type === 'account.updated' &&
			'userIds' in envelope.audience
		) {
			const sockets = envelope.audience.userIds.flatMap((id) => [...this.registry.socketsOf(id)]);
			void this.refreshRole(sockets);
		}
	}

	private async refreshRole(sockets: readonly ClientSocket[]): Promise<void> {
		for (const userId of new Set(sockets.map((s) => s.userId))) {
			try {
				const isAdmin = (await this.users.findById(userId))?.role === 'ADMIN';
				for (const socket of sockets) if (socket.userId === userId) socket.isAdmin = isAdmin;
			} catch (error) {
				this.logger.warn(`Role lookup for user=${userId} failed: ${(error as Error).message}`);
			}
		}
	}

	private armExpiry(socket: ClientSocket, expiresAtMs: number): void {
		const delay = expiresAtMs - Date.now();
		if (delay <= 0) {
			socket.close(CLOSE.expired.code, CLOSE.expired.reason);
			return;
		}
		socket.expiryTimer = setTimeout(
			() => this.armExpiry(socket, expiresAtMs),
			Math.min(delay, MAX_TIMER_MS)
		);
		socket.expiryTimer.unref();
	}

	private beat(): void {
		for (const socket of [...this.registry.all()]) {
			if (!socket.isAlive) {
				socket.terminate();
				continue;
			}
			socket.isAlive = false;
			socket.ping();
		}
	}
}
