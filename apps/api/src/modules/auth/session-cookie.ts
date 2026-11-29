/**
 * The `access_token` cookie (`SESSION_COOKIE`): HttpOnly, SameSite=Lax, 30 days, `Secure` when
 * `COOKIE_SECURE=true`, Path `PUBLIC_BASE_PATH` or `/` (so it reaches REST and `/ws`). The only
 * code that reads or writes it.
 */
import { Inject, Injectable } from '@nestjs/common';
import { SESSION_COOKIE } from '@karketplace/contracts';
import { parseCookie } from 'cookie';
import type { Response } from 'express';
import type { IncomingMessage } from 'node:http';
import { APP_CONFIG, type AppConfig } from '../../config/config.schema.js';
import { SESSION_TTL_SECONDS } from './session-token.js';

@Injectable()
export class SessionCookie {
	constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {}

	/** The token from a request's `Cookie` header (HTTP or the socket handshake). */
	read(req: Pick<IncomingMessage, 'headers'>): string | null {
		const header = req.headers.cookie;
		if (!header) return null;
		try {
			return parseCookie(header)[SESSION_COOKIE] || null;
		} catch {
			return null;
		}
	}

	set(res: Response, token: string): void {
		res.cookie(SESSION_COOKIE, token, {
			...this.options(),
			maxAge: SESSION_TTL_SECONDS * 1000
		});
	}

	clear(res: Response): void {
		res.clearCookie(SESSION_COOKIE, this.options());
	}

	private options() {
		return {
			httpOnly: true,
			sameSite: 'lax' as const,
			secure: this.config.cookieSecure,
			// Scoped to the public base path so the cookie is not sent to other apps on the host.
			path: this.config.publicBasePath || '/'
		};
	}
}
