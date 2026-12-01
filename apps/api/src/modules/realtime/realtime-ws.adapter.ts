/**
 * WebSocket adapter for `/ws` (installed by `configureApp`). Gateways cannot authenticate on connect,
 * so the handshake is checked here in `verifyClient`: the `Origin` must be one of `APP_ORIGIN`,
 * then the bound `WsHandshakeAuthenticator` must accept the request; the principal is put on
 * `req.principal`. Without an authenticator every handshake is refused. The global `/api/v1`
 * prefix does not apply to gateway paths.
 */
import type { INestApplicationContext } from '@nestjs/common';
import { Logger } from '@nestjs/common';
import { WsAdapter } from '@nestjs/platform-ws';
import { APP_CONFIG, type AppConfig } from '../../config/config.schema.js';
import { WsHandshakeAuthenticator, type WsRequest } from './ws-handshake.js';

export class RealtimeWsAdapter extends WsAdapter {
	private readonly handshakeLogger = new Logger('RealtimeWsAdapter');

	constructor(private readonly context: INestApplicationContext) {
		super(context);
	}

	override create(port: number, options: Record<string, unknown> = {}) {
		const origins = new Set(this.context.get<AppConfig>(APP_CONFIG).appOrigins);
		return super.create(port, {
			...options,
			// ws waits for verification only when the two-argument callback form is used.
			verifyClient: (
				{ origin, req }: { origin: string; req: WsRequest },
				done: (allowed: boolean, statusCode?: number) => void
			) => {
				if (!origins.has(origin)) {
					done(false, 403);
					return;
				}
				void this.authenticate(req).then((allowed) => done(allowed, allowed ? undefined : 401));
			}
		});
	}

	private async authenticate(req: WsRequest): Promise<boolean> {
		const authenticator = this.authenticator();
		if (!authenticator) return false;
		try {
			const principal = await authenticator.authenticate(req);
			if (!principal) return false;
			req.principal = principal;
			return true;
		} catch (error) {
			this.handshakeLogger.warn(`Handshake check failed: ${(error as Error).message}`);
			return false;
		}
	}

	private authenticator(): WsHandshakeAuthenticator | null {
		try {
			return this.context.get(WsHandshakeAuthenticator, { strict: false });
		} catch {
			return null;
		}
	}
}
