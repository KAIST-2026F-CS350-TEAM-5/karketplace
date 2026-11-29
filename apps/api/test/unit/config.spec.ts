import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadConfig } from '../../src/config/config.schema.js';

/** 32 zero bytes, base64url. */
const KEY = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';

/** The variables without defaults; everything else falls back. */
const REQUIRED = {
	DATABASE_URL: 'postgresql://karketplace:karketplace@localhost:5432/karketplace',
	VALKEY_URL: 'redis://localhost:6379',
	S3_ENDPOINT: 'http://localhost:9000',
	S3_ACCESS_KEY: 'access',
	S3_SECRET_KEY: 'secret',
	JWE_SECRET: KEY,
	APP_ORIGIN: 'http://localhost:5173'
};

function errorOf(load: () => unknown): string {
	try {
		load();
	} catch (error) {
		return (error as Error).message;
	}
	throw new Error('expected the configuration to be rejected');
}

describe('NFR-QUAL-07: the API validates its configuration before it starts', () => {
	it('accepts .env.example as it is', () => {
		const example = parseEnv(readFileSync(new URL('../../.env.example', import.meta.url), 'utf8'));

		const config = loadConfig(example);

		expect(config).toMatchObject({
			env: 'development',
			port: 3001,
			databaseUrl: 'postgresql://karketplace:karketplace@localhost:5432/karketplace',
			appOrigins: ['http://localhost:5173'],
			publicBasePath: '',
			email: { sender: 'log', resendApiKey: '' },
			jobsEnabled: true
		});
		expect(config.jweSecret).toHaveLength(32);
	});

	it('fills every optional variable with its documented default', () => {
		const config = loadConfig({ ...REQUIRED });

		expect(config).toMatchObject({
			env: 'development',
			port: 3001,
			logFormat: 'text',
			trustProxy: false,
			databaseUrl: 'postgresql://karketplace:karketplace@localhost:5432/karketplace',
			valkeyUrl: 'redis://localhost:6379',
			s3: {
				endpoint: 'http://localhost:9000',
				accessKey: 'access',
				secretKey: 'secret',
				bucket: 'karketplace-images',
				region: 'us-east-1'
			},
			appOrigins: ['http://localhost:5173'],
			appOrigin: 'http://localhost:5173',
			cookieSecure: false,
			publicBasePath: '',
			email: {
				sender: 'log',
				resendApiKey: '',
				from: 'Karketplace <no-reply@karketplace.local>'
			},
			jobsEnabled: true
		});
		expect(config.jweSecret).toEqual(new Uint8Array(32));
	});

	it('refuses to load with one line per invalid variable', () => {
		const env = {
			...REQUIRED,
			DATABASE_URL: undefined,
			VALKEY_URL: 'not a url',
			PORT: 'eighty',
			JWE_SECRET: 'too-short',
			LOG_FORMAT: 'xml'
		};

		const message = errorOf(() => loadConfig(env));

		expect(message.split('\n')).toEqual([
			'Invalid configuration:',
			'  - PORT: PORT must be an integer from 1 to 65535',
			'  - LOG_FORMAT: Invalid type: Expected ("text" | "json") but received "xml"',
			'  - DATABASE_URL: DATABASE_URL is required',
			'  - VALKEY_URL: VALKEY_URL must be a URL',
			'  - JWE_SECRET: JWE_SECRET must be 32 bytes encoded as base64url'
		]);
	});

	it.each(['0', '65536', '80.5', ''])('rejects PORT=%j', (port) => {
		expect(() => loadConfig({ ...REQUIRED, PORT: port })).toThrow(
			'PORT: PORT must be an integer from 1 to 65535'
		);
	});

	it('requires a Resend API key only when email goes through Resend', () => {
		expect(() => loadConfig({ ...REQUIRED, EMAIL_SENDER: 'resend' })).toThrow(
			'Invalid configuration:\n  - RESEND_API_KEY is required when EMAIL_SENDER=resend'
		);
		expect(
			loadConfig({ ...REQUIRED, EMAIL_SENDER: 'resend', RESEND_API_KEY: 're_123' }).email
		).toEqual({
			sender: 'resend',
			resendApiKey: 're_123',
			from: 'Karketplace <no-reply@karketplace.local>'
		});
	});

	describe('booleans', () => {
		it.each([
			['true', true],
			['1', true],
			['false', false],
			['0', false]
		])('reads %j as %s', (raw, expected) => {
			const config = loadConfig({ ...REQUIRED, TRUST_PROXY: raw, JOBS_ENABLED: raw });
			expect([config.trustProxy, config.jobsEnabled]).toEqual([expected, expected]);
		});

		it('treats an empty value as unset', () => {
			const config = loadConfig({ ...REQUIRED, TRUST_PROXY: '', JOBS_ENABLED: '' });
			expect([config.trustProxy, config.jobsEnabled]).toEqual([false, true]);
		});

		it('rejects any other spelling', () => {
			expect(() => loadConfig({ ...REQUIRED, COOKIE_SECURE: 'yes' })).toThrow(/- COOKIE_SECURE: /);
		});
	});

	describe('APP_ORIGIN', () => {
		it('accepts a comma-separated list and makes the first one the public base URL', () => {
			const config = loadConfig({
				...REQUIRED,
				APP_ORIGIN: ' https://market.example/ , http://localhost:5173//,'
			});

			expect(config.appOrigins).toEqual(['https://market.example', 'http://localhost:5173']);
			expect(config.appOrigin).toBe('https://market.example');
		});

		it.each([',', 'market.example', 'https://market.example, nope'])('rejects %j', (origin) => {
			expect(() => loadConfig({ ...REQUIRED, APP_ORIGIN: origin })).toThrow(
				'APP_ORIGIN: APP_ORIGIN must be one or more comma-separated origins'
			);
		});

		// The Origin header is compared exactly, so anything else would refuse every browser write.
		it.each([
			['no scheme', 'localhost:5173'],
			['not http or https', 'mailto:team5@market.example'],
			['not a web origin', 'ftp://market.example'],
			['a path', 'http://localhost:5173/app'],
			['a query', 'https://market.example?x=1'],
			['credentials', 'https://user@market.example'],
			['upper case', 'https://Market.Example'],
			['the default port spelled out', 'https://market.example:443']
		])('rejects an entry with %s and gives its position', (_case, entry) => {
			const message = errorOf(() =>
				loadConfig({ ...REQUIRED, APP_ORIGIN: `http://localhost:5173,${entry}` })
			);

			expect(message.split('\n')).toEqual([
				'Invalid configuration:',
				'  - APP_ORIGIN: APP_ORIGIN must be one or more comma-separated origins such as https://market.example; entry 2 of 2 is not an origin'
			]);
		});

		it('counts empty entries when it gives the positions', () => {
			const message = errorOf(() =>
				loadConfig({ ...REQUIRED, APP_ORIGIN: 'http://localhost:5173,,nope,ftp://market.example' })
			);

			expect(message.split('\n')).toEqual([
				'Invalid configuration:',
				'  - APP_ORIGIN: APP_ORIGIN must be one or more comma-separated origins such as https://market.example; entries 3, 4 of 4 are not origins'
			]);
		});

		it('accepts http and https origins with a port', () => {
			const config = loadConfig({
				...REQUIRED,
				APP_ORIGIN: 'https://market.example,http://127.0.0.1:4173,http://[::1]:5173'
			});

			expect(config.appOrigins).toEqual([
				'https://market.example',
				'http://127.0.0.1:4173',
				'http://[::1]:5173'
			]);
		});
	});

	describe('PUBLIC_BASE_PATH', () => {
		it.each([
			['/karketplace', '/karketplace'],
			[' /karketplace/ ', '/karketplace'],
			['/team-5/market.v1', '/team-5/market.v1'],
			['/', ''],
			['', '']
		])('normalises %j to %j', (raw, expected) => {
			expect(loadConfig({ ...REQUIRED, PUBLIC_BASE_PATH: raw }).publicBasePath).toBe(expected);
		});

		it.each(['karketplace', '/a b', '/a//b', '/a?b=1', 'https://market.example/k'])(
			'rejects %j',
			(raw) => {
				expect(() => loadConfig({ ...REQUIRED, PUBLIC_BASE_PATH: raw })).toThrow(
					'PUBLIC_BASE_PATH: PUBLIC_BASE_PATH must be empty or a path such as /karketplace'
				);
			}
		);
	});
});

describe('NFR-QUAL-07: the process environment is read once at start-up', () => {
	afterEach(() => {
		vi.unstubAllEnvs();
		vi.resetModules();
	});

	it('prefixes app-relative links with PUBLIC_BASE_PATH and keeps the first result', async () => {
		vi.resetModules();
		for (const [name, value] of Object.entries(REQUIRED)) vi.stubEnv(name, value);
		// Vitest sets NODE_ENV=test, which the API does not accept.
		vi.stubEnv('NODE_ENV', 'development');
		vi.stubEnv('PUBLIC_BASE_PATH', '/karketplace/');
		const { loadConfig: loadFromProcess } = await import('../../src/config/config.schema.js');
		const { publicPath } = await import('../../src/common/http/public-path.js');

		const first = loadFromProcess();
		vi.stubEnv('PUBLIC_BASE_PATH', '/elsewhere');

		expect(publicPath('/images/42')).toBe('/karketplace/images/42');
		expect(loadFromProcess()).toBe(first);
	});

	it('leaves links unprefixed when given an explicit environment', async () => {
		vi.resetModules();
		const { loadConfig: load } = await import('../../src/config/config.schema.js');
		const { publicPath } = await import('../../src/common/http/public-path.js');

		load({ ...REQUIRED, PUBLIC_BASE_PATH: '/karketplace' });

		expect(publicPath('/images/42')).toBe('/images/42');
	});
});

describe('NFR-SEC-01: configuration errors never print secret values', () => {
	it('names the variable without echoing what it was set to', () => {
		const message = errorOf(() =>
			loadConfig({
				...REQUIRED,
				JWE_SECRET: 'hunter2-hunter2-hunter2',
				DATABASE_URL: 'karketplace hunter2 db'
			})
		);

		expect(message).toContain('JWE_SECRET');
		expect(message).toContain('DATABASE_URL');
		expect(message).not.toContain('hunter2');
	});

	it('keeps every secret out of the message, whether it is the invalid one or not', () => {
		const message = errorOf(() =>
			loadConfig({
				...REQUIRED,
				JWE_SECRET: 'hunter2',
				DATABASE_URL: 'postgresql://karketplace:hunter2@db host/karketplace',
				VALKEY_URL: 'redis://:hunter2@valkey host:6379',
				S3_ACCESS_KEY: 'hunter2-access',
				S3_SECRET_KEY: 'hunter2-secret',
				EMAIL_SENDER: 'resend',
				RESEND_API_KEY: 're_hunter2',
				LOG_FORMAT: 'xml',
				// Rejected (an origin has no credentials), and a pasted URL like this carries a password.
				APP_ORIGIN: 'http://localhost:5173,https://admin:hunter2@market.example'
			})
		);

		expect(message.split('\n')).toEqual([
			'Invalid configuration:',
			'  - LOG_FORMAT: Invalid type: Expected ("text" | "json") but received "xml"',
			'  - DATABASE_URL: DATABASE_URL must be a URL',
			'  - VALKEY_URL: VALKEY_URL must be a URL',
			'  - JWE_SECRET: JWE_SECRET must be 32 bytes encoded as base64url',
			'  - APP_ORIGIN: APP_ORIGIN must be one or more comma-separated origins such as https://market.example; entry 2 of 2 is not an origin'
		]);
	});

	it.each([
		['a user and password', 'https://admin:hunter2@market.example'],
		['a password and a path', 'https://:hunter2@market.example/admin'],
		['a token in the query', 'https://market.example?token=hunter2']
	])('never prints an APP_ORIGIN entry with %s', (_case, entry) => {
		const message = errorOf(() => loadConfig({ ...REQUIRED, APP_ORIGIN: entry }));

		expect(message).toContain('APP_ORIGIN');
		expect(message).toContain('entry 1 of 1');
		expect(message).not.toContain(entry);
		expect(message).not.toContain('hunter2');
	});
});
