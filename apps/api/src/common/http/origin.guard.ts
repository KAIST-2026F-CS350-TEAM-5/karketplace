/**
 * CSRF defence in depth (the cookie is already SameSite=Lax): an unsafe method (POST, PUT,
 * PATCH, DELETE) whose `Origin` (or, without it, `Referer`) is not one of `APP_ORIGIN` answers
 * FORBIDDEN. Requests with neither header (curl, server-to-server) pass; browsers always send
 * `Origin` on unsafe requests.
 */
import { Inject, Injectable, type CanActivate, type ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';
import { APP_CONFIG, type AppConfig } from '../../config/config.schema.js';
import { forbidden } from '../errors/app-error.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

@Injectable()
export class OriginGuard implements CanActivate {
	private readonly allowed: ReadonlySet<string>;

	constructor(@Inject(APP_CONFIG) config: AppConfig) {
		this.allowed = new Set(config.appOrigins);
	}

	canActivate(context: ExecutionContext): boolean {
		if (context.getType() !== 'http') return true;
		const req = context.switchToHttp().getRequest<Request>();
		if (SAFE_METHODS.has(req.method)) return true;
		const origin = req.header('origin') ?? originOf(req.header('referer'));
		if (origin === undefined || this.allowed.has(origin)) return true;
		throw forbidden('This request came from another site and was blocked.');
	}
}

function originOf(referer: string | undefined): string | undefined {
	if (!referer) return undefined;
	try {
		return new URL(referer).origin;
	} catch {
		return 'invalid';
	}
}
