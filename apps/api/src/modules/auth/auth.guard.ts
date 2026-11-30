/**
 * The global authentication guard (runs after `OriginGuard`, before the contract interceptor).
 *
 * Access rule of a handler, strictest wins:
 * - contract route (`@Endpoint(routes.x)`): `routes.x.auth`; `@Public()` cannot lower it;
 * - other handlers: `user`, or `public` with `@Public()`;
 * - `@AdminOnly()` raises either to `admin`.
 * `public`: no session is read. `optional`: a valid session is attached if present. `user`: a valid
 * session or UNAUTHENTICATED. `admin`: also role ADMIN, read from the user row loaded for this
 * request (never from the token or the request), or FORBIDDEN.
 * The session goes on the request under a symbol key; `@CurrentUser()` reads it.
 */
import { Injectable, type CanActivate, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { RouteAuth } from '@karketplace/contracts';
import type { Request } from 'express';
import { ADMIN_HANDLER, PUBLIC_HANDLER, SESSION } from '../../common/auth/auth.decorators.js';
import { forbidden, unauthenticated } from '../../common/errors/app-error.js';
import { getRouteSpec } from '../../common/http/endpoint.decorator.js';
import { messages } from './auth.policy.js';
import { SessionCookie } from './session-cookie.js';
import { SessionService } from './session.service.js';

@Injectable()
export class AuthGuard implements CanActivate {
	constructor(
		private readonly reflector: Reflector,
		private readonly sessions: SessionService,
		private readonly cookie: SessionCookie
	) {}

	async canActivate(context: ExecutionContext): Promise<boolean> {
		// Sockets are authenticated at the handshake (`SessionWsAuthenticator`).
		if (context.getType() !== 'http') return true;
		const req = context.switchToHttp().getRequest<Request>();
		// Only this guard ever fills the slot; start from empty whatever ran before.
		delete req[SESSION];
		const rule = this.ruleFor(context);
		if (rule === 'public') return true;

		const session = await this.sessions.authenticate(this.cookie.read(req));
		if (session) req[SESSION] = session;

		if (rule === 'optional') return true;
		if (!session) throw unauthenticated();
		if (rule === 'admin' && session.principal.role !== 'ADMIN') {
			throw forbidden(messages.adminOnly);
		}
		return true;
	}

	private ruleFor(context: ExecutionContext): RouteAuth {
		const targets = [context.getHandler(), context.getClass()];
		const admin = this.reflector.getAllAndOverride<boolean>(ADMIN_HANDLER, targets) === true;
		if (admin) return 'admin';
		const route = getRouteSpec(this.reflector, context);
		if (route) return route.auth;
		return this.reflector.getAllAndOverride<boolean>(PUBLIC_HANDLER, targets) === true
			? 'public'
			: 'user';
	}
}
