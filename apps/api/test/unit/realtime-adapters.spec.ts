/**
 * The realtime ports from #55, tested with fakes so no server, cookie or Valkey is needed:
 * the `/ws` handshake check in `RealtimeWsAdapter.verifyClient` (NFR-SEC-02/03) and the
 * envelopes `ValkeyRealtimePublisher` puts on the realtime channel.
 */
import { WsAdapter } from '@nestjs/platform-ws';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { APP_CONFIG } from '../../src/config/config.schema.js';
import { REALTIME_CHANNEL } from '../../src/infrastructure/realtime/realtime-publisher.port.js';
import { ValkeyRealtimePublisher } from '../../src/infrastructure/realtime/valkey-realtime.publisher.js';
import { RealtimeWsAdapter } from '../../src/modules/realtime/realtime-ws.adapter.js';
import {
	WsHandshakeAuthenticator,
	type WsPrincipal,
	type WsRequest
} from '../../src/modules/realtime/ws-handshake.js';

const APP_ORIGIN = 'http://localhost:5173';

describe('/ws handshake (RealtimeWsAdapter.verifyClient)', () => {
	type Verify = (info: { origin: string; req: WsRequest }) => Promise<boolean>;
	const principal: WsPrincipal = { userId: 'alice', isAdmin: false, jti: 'j1', exp: 9_999_999_999 };

	afterEach(() => {
		vi.restoreAllMocks();
	});

	/** Build the adapter with a fake Nest context and capture the `verifyClient` it installs. */
	function verifyWith(authenticator: WsHandshakeAuthenticator | null): Verify {
		vi.spyOn(WsAdapter.prototype, 'create').mockImplementation(
			(_port: number, options?: Record<string, unknown>) => options as never
		);
		const context = {
			get: (token: unknown) => {
				if (token === APP_CONFIG) return { appOrigins: [APP_ORIGIN] };
				if (authenticator) return authenticator;
				throw new Error('no provider');
			}
		};
		const options = new RealtimeWsAdapter(context as never).create(0) as unknown as {
			verifyClient: (
				info: Parameters<Verify>[0],
				done: (allowed: boolean, statusCode?: number) => void
			) => void;
		};
		expect(options.verifyClient).toHaveLength(2);
		return (info) => new Promise((resolve) => options.verifyClient(info, resolve));
	}

	const authenticatorReturning = (result: WsPrincipal | null | Error) => {
		const auth = {
			authenticate: vi.fn(async () => {
				if (result instanceof Error) throw result;
				return result;
			})
		};
		return auth as unknown as WsHandshakeAuthenticator & typeof auth;
	};

	const request = () => ({ headers: {} }) as WsRequest;

	it('refuses another Origin without asking the authenticator', async () => {
		const auth = authenticatorReturning(principal);
		const verify = verifyWith(auth);
		expect(await verify({ origin: 'https://evil.example', req: request() })).toBe(false);
		expect(auth.authenticate).not.toHaveBeenCalled();
	});

	it('refuses a request without a valid session', async () => {
		const verify = verifyWith(authenticatorReturning(null));
		expect(await verify({ origin: APP_ORIGIN, req: request() })).toBe(false);
	});

	it('refuses when the session check throws (for example Valkey down)', async () => {
		const verify = verifyWith(authenticatorReturning(new Error('valkey down')));
		expect(await verify({ origin: APP_ORIGIN, req: request() })).toBe(false);
	});

	it('refuses every handshake when no authenticator is bound', async () => {
		expect(await verifyWith(null)({ origin: APP_ORIGIN, req: request() })).toBe(false);
	});

	it('accepts a signed-in user from the app origin and attaches the principal', async () => {
		const req = request();
		const verify = verifyWith(authenticatorReturning(principal));
		expect(await verify({ origin: APP_ORIGIN, req })).toBe(true);
		expect(req.principal).toEqual(principal);
	});
});

describe('ValkeyRealtimePublisher (Valkey client mocked)', () => {
	const setup = () => {
		const valkey = { publish: vi.fn().mockResolvedValue(1) };
		return { valkey, publisher: new ValkeyRealtimePublisher(valkey as never) };
	};

	it('publishes events and session revocations as JSON envelopes on the realtime channel', async () => {
		const { valkey, publisher } = setup();
		const event = { type: 'message.created', conversationId: 'c1', messageId: 'm1' } as never;

		await publisher.publish({ userIds: ['u1', 'u2'] }, event);
		await publisher.revokeSession('jti-1');

		expect(valkey.publish).toHaveBeenNthCalledWith(
			1,
			REALTIME_CHANNEL,
			JSON.stringify({ type: 'event', audience: { userIds: ['u1', 'u2'] }, event })
		);
		expect(valkey.publish.mock.calls[1][0]).toBe(REALTIME_CHANNEL);
		expect(JSON.parse(valkey.publish.mock.calls[1][1])).toEqual({ type: 'revoke', jti: 'jti-1' });
	});

	it('asks every replica to close all sockets of one user', async () => {
		const { valkey, publisher } = setup();

		await publisher.closeUserSockets('u1');

		expect(valkey.publish).toHaveBeenCalledOnce();
		expect(valkey.publish.mock.calls[0][0]).toBe(REALTIME_CHANNEL);
		expect(JSON.parse(valkey.publish.mock.calls[0][1])).toEqual({
			type: 'closeUser',
			userId: 'u1'
		});
	});
});
