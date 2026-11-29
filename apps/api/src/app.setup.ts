/**
 * What `main.ts` sets on the application before it listens, kept apart so the unit tests start
 * the same pipeline: the request id and access log run first, every REST route sits under
 * `/api/v1`, and `/ws` handshakes go through `RealtimeWsAdapter`.
 */
import type { NestExpressApplication } from '@nestjs/platform-express';
import { API_PREFIX } from '@karketplace/contracts';
import { requestIdMiddleware } from './common/http/request-context.js';
import type { AppConfig } from './config/config.schema.js';
import { RealtimeWsAdapter } from './modules/realtime/realtime-ws.adapter.js';

export function configureApp(app: NestExpressApplication, config: AppConfig): void {
	app.disable('x-powered-by');
	// ETags are set explicitly from record versions (contract `etag` routes), never from bodies.
	app.set('etag', false);
	if (config.trustProxy) app.set('trust proxy', true);
	app.use(requestIdMiddleware);
	app.setGlobalPrefix(API_PREFIX.replace(/^\//, ''));
	// `/ws` handshake checks (Origin, then the session); the socket gateway registers on it.
	app.useWebSocketAdapter(new RealtimeWsAdapter(app));
}
