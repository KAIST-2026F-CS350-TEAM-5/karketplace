/**
 * Starts a small API on a random local port with the real HTTP pipeline (`configureApp` from
 * `app.setup.ts` and the global guard, interceptor and filter of `CommonModule`) around the
 * controllers a test brings. No database or other service is contacted: the Prisma client is
 * created but never queried, and tests bind fakes for any port their controllers inject.
 */
import type { AddressInfo } from 'node:net';
import type { DynamicModule, LoggerService, Provider, Type } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { configureApp } from '../../../src/app.setup.js';
import { CommonModule } from '../../../src/common/common.module.js';
import { APP_CONFIG, loadConfig, type AppConfig } from '../../../src/config/config.schema.js';

/** The browser origin the test configuration allows. */
export const APP_ORIGIN = 'http://localhost:5173';

const ENV = {
	DATABASE_URL: 'postgresql://karketplace:karketplace@127.0.0.1:1/karketplace',
	VALKEY_URL: 'redis://127.0.0.1:1',
	S3_ENDPOINT: 'http://127.0.0.1:1',
	S3_ACCESS_KEY: 'access',
	S3_SECRET_KEY: 'secret',
	JWE_SECRET: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
	APP_ORIGIN
};

/** A valid configuration for tests, with `env` on top. */
export function testConfig(env: Record<string, string> = {}): AppConfig {
	return loadConfig({ ...ENV, ...env });
}

export interface LogLine {
	level: 'log' | 'error' | 'warn' | 'debug' | 'verbose' | 'fatal';
	context: string | undefined;
	/** The message and every other argument, as text. */
	text: string;
}

/** Keeps what the app logs, so tests can read the lines instead of the console. */
class CapturingLogger implements LoggerService {
	readonly lines: LogLine[] = [];

	log(message: unknown, ...rest: unknown[]) {
		this.push('log', message, rest);
	}
	error(message: unknown, ...rest: unknown[]) {
		this.push('error', message, rest);
	}
	warn(message: unknown, ...rest: unknown[]) {
		this.push('warn', message, rest);
	}
	debug(message: unknown, ...rest: unknown[]) {
		this.push('debug', message, rest);
	}
	verbose(message: unknown, ...rest: unknown[]) {
		this.push('verbose', message, rest);
	}
	fatal(message: unknown, ...rest: unknown[]) {
		this.push('fatal', message, rest);
	}

	private push(level: LogLine['level'], message: unknown, rest: unknown[]) {
		const last = rest.at(-1);
		const context = typeof last === 'string' ? last : undefined;
		const text = [message, ...rest].map((part) => String(part)).join(' ');
		this.lines.push({ level, context, text });
	}
}

export interface TestAppSpec {
	controllers?: Type[];
	providers?: Provider[];
	/** Environment variables on top of a valid minimal configuration. */
	env?: Record<string, string>;
}

export interface TestApp {
	/** `http://127.0.0.1:<port>`; REST paths start with `/api/v1`. */
	readonly origin: string;
	readonly logs: LogLine[];
	close(): Promise<void>;
}

export async function startTestApp(spec: TestAppSpec = {}): Promise<TestApp> {
	const config = testConfig(spec.env);
	const logger = new CapturingLogger();
	const root: DynamicModule = {
		module: class TestAppModule {},
		imports: [
			{
				module: class TestConfigModule {},
				global: true,
				providers: [{ provide: APP_CONFIG, useValue: config }],
				exports: [APP_CONFIG]
			},
			CommonModule
		],
		controllers: spec.controllers ?? [],
		providers: spec.providers ?? []
	};
	const app = await NestFactory.create<NestExpressApplication>(root, {
		logger,
		abortOnError: false
	});
	configureApp(app, config);
	await app.listen(0, '127.0.0.1');
	const { port } = app.getHttpServer().address() as AddressInfo;
	return {
		origin: `http://127.0.0.1:${port}`,
		logs: logger.lines,
		close: () => app.close()
	};
}
