import { Controller, Header, Res } from '@nestjs/common';
import { routes, type RouteBodyOutput } from '@karketplace/contracts';
import type { Response } from 'express';
import { CurrentSession, type SessionInfo } from '../../common/auth/auth.decorators.js';
import { Endpoint, type EndpointReturn } from '../../common/http/endpoint.decorator.js';
import { ClientIp, ValidBody } from '../../common/http/params.js';
import { PasswordResetService } from './password-reset.service.js';
import { RegistrationService } from './registration.service.js';
import { SessionCookie } from './session-cookie.js';
import { SessionService } from './session.service.js';

@Controller()
export class AuthController {
	constructor(
		private readonly registration: RegistrationService,
		private readonly passwordReset: PasswordResetService,
		private readonly sessions: SessionService,
		private readonly cookie: SessionCookie
	) {}

	@Endpoint(routes.register)
	register(
		@ValidBody() body: RouteBodyOutput<typeof routes.register>,
		@ClientIp() ip: string
	): Promise<EndpointReturn<typeof routes.register>> {
		return this.registration.register(body, ip);
	}

	@Endpoint(routes.registerEvaluation)
	@Header('Cache-Control', 'no-store')
	registerEvaluation(
		@ValidBody() body: RouteBodyOutput<typeof routes.registerEvaluation>,
		@ClientIp() ip: string
	): Promise<EndpointReturn<typeof routes.registerEvaluation>> {
		return this.registration.registerEvaluation(body, ip);
	}

	@Endpoint(routes.verifyEmail)
	async verifyEmail(
		@ValidBody() body: RouteBodyOutput<typeof routes.verifyEmail>
	): Promise<EndpointReturn<typeof routes.verifyEmail>> {
		await this.registration.verifyEmail(body.email, body.code);
	}

	@Endpoint(routes.resendVerification)
	resendVerification(
		@ValidBody() body: RouteBodyOutput<typeof routes.resendVerification>,
		@ClientIp() ip: string
	): Promise<EndpointReturn<typeof routes.resendVerification>> {
		return this.registration.resend(body.email, ip);
	}

	@Endpoint(routes.login)
	async login(
		@ValidBody() body: RouteBodyOutput<typeof routes.login>,
		@ClientIp() ip: string,
		@Res({ passthrough: true }) res: Response
	): Promise<EndpointReturn<typeof routes.login>> {
		const { user, token } = await this.sessions.login(body.email, body.password, ip);
		this.cookie.set(res, token);
		return user;
	}

	@Endpoint(routes.logout)
	async logout(
		@CurrentSession() session: SessionInfo | null,
		@Res({ passthrough: true }) res: Response
	): Promise<EndpointReturn<typeof routes.logout>> {
		if (session) await this.sessions.logout(session);
		this.cookie.clear(res);
	}

	@Endpoint(routes.requestPasswordReset)
	async requestPasswordReset(
		@ValidBody() body: RouteBodyOutput<typeof routes.requestPasswordReset>,
		@ClientIp() ip: string
	): Promise<EndpointReturn<typeof routes.requestPasswordReset>> {
		await this.passwordReset.request(body.email, ip);
	}

	@Endpoint(routes.requestEvaluationPasswordReset)
	@Header('Cache-Control', 'no-store')
	requestEvaluationPasswordReset(
		@ValidBody() body: RouteBodyOutput<typeof routes.requestEvaluationPasswordReset>,
		@ClientIp() ip: string
	): Promise<EndpointReturn<typeof routes.requestEvaluationPasswordReset>> {
		return this.passwordReset.requestEvaluation(body.email, ip);
	}

	@Endpoint(routes.resetPassword)
	async resetPassword(
		@ValidBody() body: RouteBodyOutput<typeof routes.resetPassword>,
		@ClientIp() ip: string
	): Promise<EndpointReturn<typeof routes.resetPassword>> {
		await this.passwordReset.reset(body, ip);
	}
}
