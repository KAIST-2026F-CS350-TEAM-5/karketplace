/**
 * The `/ws` gateway and the per-replica socket registry, with fake sockets and a fake Valkey
 * subscriber, so no server or Valkey is needed: who receives each envelope from the channel,
 * which sockets a sign-out or a password reset closes, and the gateway's own rules (no principal,
 * inbound frames, token expiry, heartbeat, malformed envelopes, role refresh).
 */
import { EventEmitter } from 'node:events';
import type { ServerEvent } from '@karketplace/contracts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
	REALTIME_CHANNEL,
	type RealtimeEnvelope
} from '../../src/infrastructure/realtime/realtime-publisher.port.js';
import { RealtimeGateway } from '../../src/modules/realtime/realtime.gateway.js';
import { SocketRegistry, type ClientSocket } from '../../src/modules/realtime/socket-registry.js';
import type { WsPrincipal, WsRequest } from '../../src/modules/realtime/ws-handshake.js';

/** The parts of a `ws` socket the gateway and the registry use. */
class FakeSocket extends EventEmitter {
	readonly OPEN = 1;
	readyState = 1;
	readonly frames: unknown[] = [];
	closedWith?: { code: number; reason: string };
	terminated = false;
	pings = 0;

	send(data: string, callback?: (error?: Error) => void): void {
		this.frames.push(JSON.parse(data));
		callback?.();
	}

	close(code: number, reason: string): void {
		this.closedWith = { code, reason };
		this.readyState = 2;
	}

	terminate(): void {
		this.terminated = true;
		this.readyState = 3;
	}

	ping(): void {
		this.pings += 1;
	}
}

/** A registered socket of `userId`, built the way the gateway builds one. */
function socketOf(userId: string, extra: Partial<ClientSocket> = {}): FakeSocket & ClientSocket {
	return Object.assign(new FakeSocket(), {
		userId,
		jti: `${userId}-session`,
		isAlive: true,
		isAdmin: false,
		...extra
	}) as FakeSocket & ClientSocket;
}

const created: ServerEvent = { type: 'message.created', conversationId: 'c1', messageId: 'm1' };

describe('FR-MSG-04, NFR-SEC-03: an event reaches only the sockets of its audience', () => {
	it('sends to every socket of each listed user once, and to nobody else', () => {
		const registry = new SocketRegistry();
		const kimLaptop = socketOf('kim');
		const kimPhone = socketOf('kim');
		const owner = socketOf('owner');
		const lee = socketOf('lee');
		for (const s of [kimLaptop, kimPhone, owner, lee]) registry.add(s);

		registry.deliver({
			type: 'event',
			audience: { userIds: ['kim', 'owner', 'kim'] },
			event: created
		});

		expect(kimLaptop.frames).toEqual([created]);
		expect(kimPhone.frames).toEqual([created]);
		expect(owner.frames).toEqual([created]);
		expect(lee.frames).toEqual([]);
	});

	it('skips a socket that is closing and a user with no socket on this replica', () => {
		const registry = new SocketRegistry();
		const closing = socketOf('kim');
		closing.readyState = 2;
		registry.add(closing);

		registry.deliver({ type: 'event', audience: { userIds: ['kim', 'absent'] }, event: created });

		expect(closing.frames).toEqual([]);
	});

	it('sends an administrator audience to administrators only', () => {
		const registry = new SocketRegistry();
		const admin = socketOf('admin', { isAdmin: true });
		const student = socketOf('kim');
		registry.add(admin);
		registry.add(student);
		const event: ServerEvent = { type: 'report.updated', reportId: 'r1' };

		registry.deliver({ type: 'event', audience: { admins: true }, event });

		expect(admin.frames).toEqual([event]);
		expect(student.frames).toEqual([]);
	});

	it('forgets a removed socket, and a user once their last socket is gone', () => {
		const registry = new SocketRegistry();
		const a = socketOf('kim');
		const b = socketOf('kim');
		registry.add(a);
		registry.add(b);

		registry.remove(a);
		expect([...registry.socketsOf('kim')]).toEqual([b]);
		registry.remove(b);
		expect(registry.size).toBe(0);
		expect([...registry.socketsOf('kim')]).toEqual([]);
	});
});

describe('FR-AUTH-08, FR-AUTH-10: signing out or resetting the password closes sockets', () => {
	it('tells the signed-out session, closes only its sockets with 4001, and keeps the others', () => {
		const registry = new SocketRegistry();
		const signedOut = socketOf('kim', { jti: 'laptop' });
		const otherSession = socketOf('kim', { jti: 'phone' });
		registry.add(signedOut);
		registry.add(otherSession);

		registry.deliver({ type: 'revoke', jti: 'laptop' });

		expect(signedOut.frames).toEqual([{ type: 'session.revoked', reason: 'LOGOUT' }]);
		expect(signedOut.closedWith).toEqual({ code: 4001, reason: 'Signed out' });
		expect(otherSession.frames).toEqual([]);
		expect(otherSession.closedWith).toBeUndefined();
	});

	it('closes every socket of a user whose password was reset, and no one else’s', () => {
		const registry = new SocketRegistry();
		const laptop = socketOf('kim', { jti: 'laptop' });
		const phone = socketOf('kim', { jti: 'phone' });
		const lee = socketOf('lee');
		for (const s of [laptop, phone, lee]) registry.add(s);

		registry.deliver({ type: 'closeUser', userId: 'kim' });

		for (const s of [laptop, phone]) {
			expect(s.closedWith).toEqual({ code: 4001, reason: 'Password changed' });
		}
		expect(lee.closedWith).toBeUndefined();
	});
});

describe('SDD 5.4.2: the gateway keeps /ws server-to-client and bounded by the session', () => {
	let registry: SocketRegistry;
	let subscriber: EventEmitter & { subscribe: ReturnType<typeof vi.fn> };
	let roles: Map<string, 'STUDENT' | 'ADMIN'>;
	let gateway: RealtimeGateway;

	const principal = (userId: string, extra: Partial<WsPrincipal> = {}): WsPrincipal => ({
		userId,
		isAdmin: false,
		jti: `${userId}-session`,
		exp: Math.floor(Date.now() / 1000) + 3600,
		...extra
	});

	function connect(p: WsPrincipal | undefined): FakeSocket & ClientSocket {
		const client = new FakeSocket();
		gateway.handleConnection(client as never, { principal: p } as WsRequest);
		return client as FakeSocket & ClientSocket;
	}

	/** An envelope arriving on the Valkey channel, as `ValkeyRealtimePublisher` writes it. */
	const fromChannel = (envelope: RealtimeEnvelope | string) =>
		subscriber.emit(
			'message',
			REALTIME_CHANNEL,
			typeof envelope === 'string' ? envelope : JSON.stringify(envelope)
		);

	beforeEach(async () => {
		vi.useFakeTimers();
		registry = new SocketRegistry();
		subscriber = Object.assign(new EventEmitter(), { subscribe: vi.fn(async () => 1) });
		roles = new Map();
		const users = { findById: async (id: string) => ({ id, role: roles.get(id) ?? 'STUDENT' }) };
		gateway = new RealtimeGateway(registry, users as never, subscriber as never);
		await gateway.onModuleInit();
	});

	afterEach(() => {
		gateway.onModuleDestroy();
		vi.useRealTimers();
	});

	it('subscribes to the realtime channel and delivers what arrives on it', () => {
		const kim = connect(principal('kim'));

		fromChannel({ type: 'event', audience: { userIds: ['kim'] }, event: created });
		subscriber.emit(
			'message',
			'another-channel',
			JSON.stringify({ type: 'closeUser', userId: 'kim' })
		);

		expect(subscriber.subscribe).toHaveBeenCalledWith(REALTIME_CHANNEL);
		expect(kim.frames).toEqual([created]);
		expect(kim.closedWith).toBeUndefined();
	});

	it('terminates a connection that reached it without a principal', () => {
		const anonymous = connect(undefined);

		expect(anonymous.terminated).toBe(true);
		expect(registry.size).toBe(0);
	});

	it('closes the socket with 1008 on any frame from the browser', () => {
		const kim = connect(principal('kim'));

		kim.emit('message', Buffer.from('hello'));

		expect(kim.closedWith).toEqual({ code: 1008, reason: 'This socket only sends' });
	});

	it('closes the socket with 4001 when its token expires, not before', () => {
		const kim = connect(principal('kim', { exp: Math.floor(Date.now() / 1000) + 60 }));

		vi.advanceTimersByTime(59_000);
		expect(kim.closedWith).toBeUndefined();
		vi.advanceTimersByTime(1_000);
		expect(kim.closedWith).toEqual({ code: 4001, reason: 'Session expired' });
	});

	it('closes at once a socket whose token has already expired', () => {
		const kim = connect(principal('kim', { exp: Math.floor(Date.now() / 1000) - 1 }));

		expect(kim.closedWith).toEqual({ code: 4001, reason: 'Session expired' });
	});

	it('forgets a socket when it disconnects', () => {
		const kim = connect(principal('kim'));

		gateway.handleDisconnect(kim as never);

		expect(registry.size).toBe(0);
	});

	it('pings every 30 seconds and terminates a socket that missed the last pong', () => {
		const answering = connect(principal('kim'));
		const silent = connect(principal('lee'));

		vi.advanceTimersByTime(30_000);
		expect([answering.pings, silent.pings]).toEqual([1, 1]);
		answering.emit('pong');
		vi.advanceTimersByTime(30_000);

		expect(answering.terminated).toBe(false);
		expect(answering.pings).toBe(2);
		expect(silent.terminated).toBe(true);
	});

	it('ignores a malformed envelope and keeps delivering', () => {
		const kim = connect(principal('kim'));

		fromChannel('{not json');
		fromChannel({ type: 'event', audience: { userIds: ['kim'] }, event: created });

		expect(kim.frames).toEqual([created]);
	});

	it('re-reads the role on account.updated, so a new administrator gets admin events', async () => {
		const kim = connect(principal('kim'));
		roles.set('kim', 'ADMIN');

		fromChannel({
			type: 'event',
			audience: { userIds: ['kim'] },
			event: { type: 'account.updated' }
		});
		await vi.waitFor(() => expect(kim.isAdmin).toBe(true));
		fromChannel({
			type: 'event',
			audience: { admins: true },
			event: { type: 'report.updated', reportId: 'r1' }
		});

		expect(kim.frames).toEqual([
			{ type: 'account.updated' },
			{ type: 'report.updated', reportId: 'r1' }
		]);
	});

	it('closes every socket with 1001 when the server shuts down', () => {
		const kim = connect(principal('kim'));
		const lee = connect(principal('lee'));

		gateway.onModuleDestroy();

		for (const s of [kim, lee]) {
			expect(s.closedWith).toEqual({ code: 1001, reason: 'Server shutting down' });
		}
	});
});
