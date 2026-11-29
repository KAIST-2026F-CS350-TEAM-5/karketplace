import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { WsHandshakeAuthenticator } from '../realtime/ws-handshake.js';
import { UsersModule } from '../users/users.module.js';
import { AuthRateLimits } from './auth-rate-limits.js';
import { AuthController } from './auth.controller.js';
import { AuthGuard } from './auth.guard.js';
import { BcryptPasswordHasher, PasswordHasher } from './password-hasher.js';
import { PasswordResetService } from './password-reset.service.js';
import { RegistrationService } from './registration.service.js';
import { SessionCookie } from './session-cookie.js';
import { JoseSessionTokens, SessionTokens } from './session-token.js';
import { SessionWsAuthenticator } from './session-ws.authenticator.js';
import { SessionService } from './session.service.js';
import { VerificationCodes } from './verification-codes.js';

/**
 * Sign-up, sign-in, sessions and password reset. Registers the global `AuthGuard` (every route is
 * private unless its contract route says otherwise) and binds `WsHandshakeAuthenticator` for `/ws`.
 * Feature modules import nothing from here: use `@CurrentUser()` from `common/auth` and
 * `RestrictionPolicy` from the users module.
 */
@Module({
	imports: [UsersModule],
	controllers: [AuthController],
	providers: [
		SessionService,
		RegistrationService,
		PasswordResetService,
		SessionCookie,
		AuthRateLimits,
		{ provide: SessionTokens, useClass: JoseSessionTokens },
		{ provide: PasswordHasher, useClass: BcryptPasswordHasher },
		VerificationCodes,
		{ provide: WsHandshakeAuthenticator, useClass: SessionWsAuthenticator },
		{ provide: APP_GUARD, useClass: AuthGuard }
	]
})
export class AuthModule {}
