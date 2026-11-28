/**
 * Valkey connections. `VALKEY` runs commands; `VALKEY_SUB` is a second connection reserved for
 * SUBSCRIBE (a subscribed connection cannot run other commands), created on first injection.
 * Inject with `@Inject(VALKEY) valkey: Valkey`. Feature code uses the store ports instead; the
 * health probe, which is not a feature module, pings `VALKEY` directly.
 */
import { Logger, type Provider } from '@nestjs/common';
import { Valkey } from 'iovalkey';
import { APP_CONFIG, type AppConfig } from '../../config/config.schema.js';

export const VALKEY = Symbol('VALKEY');
export const VALKEY_SUB = Symbol('VALKEY_SUB');

const logger = new Logger('Valkey');

function connect(url: string, name: string): Valkey {
	const client = new Valkey(url, {
		connectionName: `karketplace-api-${name}`,
		// Fail commands fast while disconnected instead of queueing them for a long time.
		maxRetriesPerRequest: 2,
		retryStrategy: (attempt) => Math.min(attempt * 200, 5000)
	});
	let reported = false;
	client.on('error', (error: Error) => {
		if (!reported) logger.error(`${name} connection error: ${error.message}`);
		reported = true;
	});
	client.on('ready', () => {
		if (reported) logger.log(`${name} connection ready`);
		reported = false;
	});
	return client;
}

export const valkeyProviders: Provider[] = [
	{
		provide: VALKEY,
		inject: [APP_CONFIG],
		useFactory: (config: AppConfig) => connect(config.valkeyUrl, 'cmd')
	},
	{
		provide: VALKEY_SUB,
		inject: [APP_CONFIG],
		useFactory: (config: AppConfig) => connect(config.valkeyUrl, 'sub')
	}
];
