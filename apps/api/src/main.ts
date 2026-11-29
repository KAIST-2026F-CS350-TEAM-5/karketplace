import 'reflect-metadata';
import { ConsoleLogger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { API_PREFIX } from '@karketplace/contracts';
import { AppModule } from './app.module.js';
import { configureApp } from './app.setup.js';
import { loadConfig } from './config/config.schema.js';

async function bootstrap(): Promise<void> {
	const config = loadConfig();
	const logger = new ConsoleLogger({
		json: config.logFormat === 'json',
		colors: config.logFormat === 'text' && Boolean(process.stdout.isTTY)
	});
	const app = await NestFactory.create<NestExpressApplication>(AppModule, { logger });

	configureApp(app, config);
	app.enableShutdownHooks();

	await app.listen(config.port);
	logger.log(`Karketplace API listening on :${config.port}${API_PREFIX}`, 'Bootstrap');
}

bootstrap().catch((error: unknown) => {
	console.error(error instanceof Error ? error.message : error);
	process.exit(1);
});
