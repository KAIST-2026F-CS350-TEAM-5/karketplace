import { Injectable } from '@nestjs/common';
import type { IncomingMessage } from 'node:http';
import { WsHandshakeAuthenticator, type WsPrincipal } from '../realtime/ws-handshake.js';
import { SessionCookie } from './session-cookie.js';
import { SessionService } from './session.service.js';

/** `/ws` handshake: the same cookie and the same checks as an HTTP `user` route. */
@Injectable()
export class SessionWsAuthenticator extends WsHandshakeAuthenticator {
	constructor(
		private readonly sessions: SessionService,
		private readonly cookie: SessionCookie
	) {
		super();
	}

	async authenticate(req: IncomingMessage): Promise<WsPrincipal | null> {
		const session = await this.sessions.authenticate(this.cookie.read(req));
		if (!session) return null;
		return {
			userId: session.principal.id,
			isAdmin: session.principal.isAdmin,
			jti: session.jti,
			exp: session.exp
		};
	}
}
