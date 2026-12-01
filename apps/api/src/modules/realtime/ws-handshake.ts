/**
 * Who opened a socket. A gateway reads `req.principal` in `handleConnection(client, req)`. The auth
 * module binds `WsHandshakeAuthenticator` to `SessionWsAuthenticator` (cookie → JWE → blacklist,
 * the checks of an HTTP `user` route); while none is bound, `RealtimeWsAdapter` refuses every
 * handshake.
 */
import type { IncomingMessage } from 'node:http';

export interface WsPrincipal {
	userId: string;
	isAdmin: boolean;
	jti: string;
	/** Token expiry, seconds since the epoch: the gateway closes the socket then. */
	exp: number;
}

export type WsRequest = IncomingMessage & { principal?: WsPrincipal };

export abstract class WsHandshakeAuthenticator {
	/** `null` rejects the handshake with 401. */
	abstract authenticate(req: IncomingMessage): Promise<WsPrincipal | null>;
}
