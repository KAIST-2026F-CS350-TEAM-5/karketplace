/**
 * Sessions: sign-in, sign-out, and the per-request check used by the HTTP guard and the socket
 * handshake. A token authenticates only when it decrypts and is unexpired, its `jti` is not on the
 * blacklist, the user exists, is ACTIVE and verified, and its `ver` equals the user's current
 * `tokenVersion`. Cost per request: one user lookup by primary key and one Valkey EXISTS, in
 * parallel. While Valkey is down, an indexed audit-log lookup takes the place of the EXISTS.
 */
import { Inject, Injectable, Logger } from '@nestjs/common';
import { KAIST_EMAIL_PATTERN, type CurrentUser } from '@karketplace/contracts';
import { AuditLogService } from '../../common/audit/audit-log.service.js';
import type { Principal, SessionInfo } from '../../common/auth/auth.decorators.js';
import { invalidCredentials, unverified } from '../../common/errors/app-error.js';
import { EventBus } from '../../common/events/event-bus.js';
import { Transactional } from '../../common/persistence/transactional.js';
import { APP_CONFIG, type AppConfig } from '../../config/config.schema.js';
import { TokenBlacklist } from '../../infrastructure/valkey/valkey-stores.js';
import { UsersService, canSignIn, type UserRecord } from '../users/users.service.js';
import { AuthRateLimits } from './auth-rate-limits.js';
import { RATE_LIMITS } from './auth.policy.js';
import { evaluationEmail } from './evaluation-email.js';
import { PasswordHasher } from './password-hasher.js';
import { SessionTokens } from './session-token.js';

export interface SignedIn {
	user: CurrentUser;
	token: string;
}

@Injectable()
export class SessionService {
	private readonly logger = new Logger('Session');

	constructor(
		private readonly tokens: SessionTokens,
		private readonly blacklist: TokenBlacklist,
		private readonly users: UsersService,
		private readonly passwords: PasswordHasher,
		private readonly limits: AuthRateLimits,
		private readonly audit: AuditLogService,
		private readonly events: EventBus,
		@Inject(APP_CONFIG) private readonly config: AppConfig
	) {}

	/**
	 * The session a token stands for, or `null`. When the blacklist cannot be read (Valkey down),
	 * the sign-out records in PostgreSQL decide instead and a warning is logged; database failures
	 * throw (→ 500).
	 */
	async authenticate(token: string | null): Promise<SessionInfo | null> {
		if (!token) return null;
		const claims = await this.tokens.read(token);
		if (!claims) return null;
		const [revoked, user] = await Promise.all([
			this.isRevoked(claims.jti),
			this.users.findById(claims.sub)
		]);
		if (revoked || !user || !canSignIn(user)) return null;
		if (user.tokenVersion !== claims.ver) return null;
		return Object.freeze({ principal: toPrincipal(user), jti: claims.jti, exp: claims.exp });
	}

	async login(email: string, password: string, ip: string): Promise<SignedIn> {
		await this.limits.enforce([RATE_LIMITS.loginIp, ip]);
		const directUser = await this.users.findByEmail(email);
		const accountEmail =
			!directUser && this.config.evaluationSignup && KAIST_EMAIL_PATTERN.test(email)
				? evaluationEmail(email, this.config.jweSecret)
				: email;
		await this.limits.enforce([RATE_LIMITS.loginEmail, accountEmail]);
		const user = accountEmail === email ? directUser : await this.users.findByEmail(accountEmail);
		const ok = user
			? await this.passwords.verify(password, user.passwordHash)
			: await this.passwords.verifyDummy(password);
		if (!user || !ok) throw invalidCredentials();
		if (!canSignIn(user)) throw unverified();
		const { token, claims } = await this.tokens.issue(user.id, user.tokenVersion);
		await this.recordLogin(user.id, claims.jti);
		await this.limits.reset(RATE_LIMITS.loginEmail, accountEmail);
		return { user: await this.users.toCurrentUser(user), token };
	}

	/**
	 * Ends one session: its `jti` stays on the blacklist until the token would have expired, and
	 * `session.revoked` is published (with the `jti`) for whatever holds that session's sockets.
	 */
	async logout(session: SessionInfo): Promise<void> {
		await this.blacklist.revoke(session.jti, session.exp);
		await this.recordLogout(session);
	}

	/**
	 * Whether the token was signed out. The Valkey blacklist answers; while it cannot be read, the
	 * `auth.logout` entry that every sign-out also writes to the audit log answers (SDD 5.7.1).
	 */
	private async isRevoked(jti: string): Promise<boolean> {
		try {
			return await this.blacklist.isRevoked(jti);
		} catch (error) {
			this.logger.warn(
				`Token blacklist unavailable, checking the sign-out records in the database: ${(error as Error).message}`
			);
			return this.audit.hasEntry({ action: 'auth.logout', targetType: 'Session', targetId: jti });
		}
	}

	@Transactional()
	private async recordLogin(userId: string, jti: string): Promise<void> {
		await this.audit.record({
			action: 'auth.login',
			actorId: userId,
			targetType: 'Session',
			targetId: jti
		});
	}

	@Transactional()
	private async recordLogout(session: SessionInfo): Promise<void> {
		await this.audit.record({
			action: 'auth.logout',
			actorId: session.principal.id,
			targetType: 'Session',
			targetId: session.jti
		});
		await this.events.publish('session.revoked', {
			userId: session.principal.id,
			jti: session.jti
		});
	}
}

function toPrincipal(user: UserRecord): Principal {
	return Object.freeze({
		id: user.id,
		role: user.role,
		displayName: user.displayName,
		isAdmin: user.role === 'ADMIN'
	});
}
