/**
 * Cross-cutting pieces every feature module relies on, registered once:
 * transactions (CLS + Prisma adapter), the event bus, the audit log, and the global HTTP
 * pipeline: `OriginGuard` → `ContractInterceptor` → handler, with `AppExceptionFilter` producing
 * every error body. The session guard, which comes with accounts and sessions, runs after
 * `OriginGuard`.
 */
import { Global, Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { ClsPluginTransactional } from '@nestjs-cls/transactional';
import { TransactionalAdapterPrisma } from '@nestjs-cls/transactional-adapter-prisma';
import { randomUUID } from 'node:crypto';
import type { Request } from 'express';
import { ClsModule } from 'nestjs-cls';
import { AuditLogService } from './audit/audit-log.service.js';
import { EventBus } from './events/event-bus.js';
import { EventLoggingSubscriber } from './events/event-logging.subscriber.js';
import { ContractInterceptor } from './http/contract.interceptor.js';
import { AppExceptionFilter } from './http/exception.filter.js';
import { OriginGuard } from './http/origin.guard.js';
import { PrismaModule } from './persistence/prisma.module.js';
import { PrismaService } from './persistence/prisma.service.js';

@Global()
@Module({
	imports: [
		PrismaModule,
		ClsModule.forRoot({
			global: true,
			middleware: {
				mount: true,
				generateId: true,
				idGenerator: (req: Request) => req.requestId ?? randomUUID()
			},
			plugins: [
				new ClsPluginTransactional({
					imports: [PrismaModule],
					adapter: new TransactionalAdapterPrisma({
						prismaInjectionToken: PrismaService,
						sqlFlavor: 'postgresql'
					})
				})
			]
		})
	],
	providers: [
		EventBus,
		EventLoggingSubscriber,
		AuditLogService,
		{ provide: APP_GUARD, useClass: OriginGuard },
		{ provide: APP_INTERCEPTOR, useClass: ContractInterceptor },
		{ provide: APP_FILTER, useClass: AppExceptionFilter }
	],
	exports: [EventBus, AuditLogService]
})
export class CommonModule {}
