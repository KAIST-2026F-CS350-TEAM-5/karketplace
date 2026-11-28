/**
 * Ports and adapters. Every external service is an abstract class (the port, also the DI token)
 * bound here to its adapter; feature code injects the port only. To add a port: write
 * `<name>.port.ts` with the abstract class, one or more adapters beside it, bind it below (choose
 * the adapter from `AppConfig` with a factory when there is more than one), and export it.
 */
import { Global, Inject, Module, type OnApplicationShutdown } from '@nestjs/common';
import type { Valkey } from 'iovalkey';
import { APP_CONFIG, type AppConfig } from '../config/config.schema.js';
import { EmailSender } from './email/email-sender.port.js';
import { LoggingEmailSender } from './email/logging-email.sender.js';
import { ResendEmailSender } from './email/resend-email.sender.js';
import { LoggingPushSender } from './push/logging-push.sender.js';
import { PushSender } from './push/push-sender.port.js';
import { RealtimePublisher } from './realtime/realtime-publisher.port.js';
import { ValkeyRealtimePublisher } from './realtime/valkey-realtime.publisher.js';
import { ObjectStorage } from './storage/object-storage.port.js';
import { S3ObjectStorage } from './storage/s3-object-storage.js';
import {
	JobLock,
	RateLimiter,
	RestrictionCache,
	TokenBlacklist,
	ValkeyJobLock,
	ValkeyRateLimiter,
	ValkeyRestrictionCache,
	ValkeyTokenBlacklist,
	ValkeyVerificationCodeStore,
	VerificationCodeStore
} from './valkey/valkey-stores.js';
import { VALKEY, VALKEY_SUB, valkeyProviders } from './valkey/valkey.providers.js';

const ports = [
	EmailSender,
	ObjectStorage,
	PushSender,
	RealtimePublisher,
	VerificationCodeStore,
	TokenBlacklist,
	RestrictionCache,
	JobLock,
	RateLimiter
];

@Global()
@Module({
	providers: [
		...valkeyProviders,
		LoggingEmailSender,
		ResendEmailSender,
		{
			provide: EmailSender,
			inject: [APP_CONFIG, LoggingEmailSender, ResendEmailSender],
			useFactory: (config: AppConfig, log: LoggingEmailSender, resend: ResendEmailSender) =>
				config.email.sender === 'resend' ? resend : log
		},
		{ provide: ObjectStorage, useClass: S3ObjectStorage },
		{ provide: PushSender, useClass: LoggingPushSender },
		{ provide: RealtimePublisher, useClass: ValkeyRealtimePublisher },
		{ provide: VerificationCodeStore, useClass: ValkeyVerificationCodeStore },
		{ provide: TokenBlacklist, useClass: ValkeyTokenBlacklist },
		{ provide: RestrictionCache, useClass: ValkeyRestrictionCache },
		{ provide: JobLock, useClass: ValkeyJobLock },
		{ provide: RateLimiter, useClass: ValkeyRateLimiter }
	],
	exports: [...ports, VALKEY, VALKEY_SUB]
})
export class InfrastructureModule implements OnApplicationShutdown {
	constructor(
		@Inject(VALKEY) private readonly valkey: Valkey,
		@Inject(VALKEY_SUB) private readonly subscriber: Valkey
	) {}

	async onApplicationShutdown(): Promise<void> {
		await Promise.allSettled([this.subscriber.quit(), this.valkey.quit()]);
	}
}
