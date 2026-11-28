/**
 * Who is calling, as established by the global session guard. The guard comes with accounts and
 * sessions; until it is installed no request carries a session, so `@CurrentUser()` answers
 * UNAUTHENTICATED and `@OptionalUser()` gives `null`. The rules it enforces:
 *
 * Every route is private by default. A contract route (`@Endpoint(routes.x)`) gets its access rule
 * from `routes.x.auth`: `public`, `optional`, `user` (signed-in, verified, active account) or
 * `admin` (the same, plus role ADMIN read from the database on this request). A handler without a
 * contract route needs a signed-in user unless it is marked `@Public()`; `@AdminOnly()` raises any
 * handler to administrators only. Neither decorator can lower a contract route's rule.
 *
 *   @Endpoint(routes.createListing)
 *   create(@CurrentUser() me: Principal, @ValidBody() body: ...) {
 *     return this.listings.create(me.id, body);       // the actor id always comes from here
 *   }
 *
 * The principal is built by the guard from the decrypted session token and the user row; it is
 * never read from the body, the query or a header the client controls.
 */
import { createParamDecorator, SetMetadata, type ExecutionContext } from '@nestjs/common';
import type { Role } from '@karketplace/contracts';
import type { Request } from 'express';
import { unauthenticated } from '../errors/app-error.js';

/** The signed-in account for this request. Immutable. */
export interface Principal {
	readonly id: string;
	readonly role: Role;
	readonly displayName: string;
	readonly isAdmin: boolean;
}

/** The session the request authenticated with (logout and the socket handshake use it). */
export interface SessionInfo {
	readonly principal: Principal;
	/** Token id, the blacklist key. */
	readonly jti: string;
	/** Token expiry, seconds since the epoch. */
	readonly exp: number;
}

/** Request slot written only by the guard. A symbol, so no body or header can collide with it. */
export const SESSION = Symbol('karketplace:session');

declare module 'express' {
	interface Request {
		[SESSION]?: SessionInfo;
	}
}

export const PUBLIC_HANDLER = Symbol('karketplace:public');
export const ADMIN_HANDLER = Symbol('karketplace:admin');

/** A non-contract handler that needs no session (health). Ignored on contract routes. */
export const Public = (): MethodDecorator & ClassDecorator => SetMetadata(PUBLIC_HANDLER, true);

/** Administrators only, on top of whatever the route says. */
export const AdminOnly = (): MethodDecorator & ClassDecorator => SetMetadata(ADMIN_HANDLER, true);

function sessionOf(context: ExecutionContext): SessionInfo | undefined {
	return context.switchToHttp().getRequest<Request>()[SESSION];
}

/**
 * The signed-in user. Answers UNAUTHENTICATED when there is none, so using it on a public route
 * fails closed instead of handing out `undefined`.
 */
export const CurrentUser = createParamDecorator((_: unknown, context: ExecutionContext) => {
	const session = sessionOf(context);
	if (!session) throw unauthenticated();
	return session.principal;
});

/** The signed-in user or `null` (routes whose `auth` is `optional`). */
export const OptionalUser = createParamDecorator(
	(_: unknown, context: ExecutionContext): Principal | null => sessionOf(context)?.principal ?? null
);

/** The whole session or `null` (logout only needs this). */
export const CurrentSession = createParamDecorator(
	(_: unknown, context: ExecutionContext): SessionInfo | null => sessionOf(context) ?? null
);
