/**
 * What the feature test supports (`listings.ts`, `requests.ts`) share: `MemoryPrisma`, the base of
 * their stand-ins for `PrismaService` (tables as `MemoryTable`s, see `memory-table.ts`, the audit
 * log among them, and a `$transaction` that rolls back); `startMemoryApp`, a Nest application
 * context whose `@Transactional()` runs over such a stand-in; and helpers their tests use.
 */
import { randomUUID } from 'node:crypto';
import type { DynamicModule, INestApplicationContext, Provider, Type } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { ClsPluginTransactional, TransactionHost } from '@nestjs-cls/transactional';
import { TransactionalAdapterPrisma } from '@nestjs-cls/transactional-adapter-prisma';
import { ClsModule } from 'nestjs-cls';
import { AuditLogService } from '../../../src/common/audit/audit-log.service.js';
import type { Principal } from '../../../src/common/auth/auth.decorators.js';
import { AppError } from '../../../src/common/errors/app-error.js';
import type { DomainEvent } from '../../../src/common/events/domain-events.js';
import { EventBus } from '../../../src/common/events/event-bus.js';
import { APP_CONFIG } from '../../../src/config/config.schema.js';
import type { UserRecord } from '../../../src/modules/users/user.repository.js';
import { testConfig } from './http-app.js';
import { MemoryTable, type Row } from './memory-table.js';

export type AuditRow = Row & { action: string; actorId: string | null; targetId: string | null };

/**
 * Stands in for `PrismaService`: the `auditLog` table here, a feature's tables as fields of its
 * subclass. A `$transaction` that throws puts every table back as it was, as a rolled-back
 * transaction does.
 */
export abstract class MemoryPrisma {
	readonly auditLog = new MemoryTable<AuditRow>(
		() => ({
			id: randomUUID(),
			requestId: null,
			metadata: null,
			createdAt: new Date()
		}),
		{ json: ['metadata'] }
	);

	async $transaction<R>(fn: (tx: unknown) => Promise<R>): Promise<R> {
		const tables = Object.values(this).filter(
			(field): field is MemoryTable<Row> => field instanceof MemoryTable
		);
		const before = tables.map((table) => structuredClone(table.rows));
		try {
			return await fn(this);
		} catch (error) {
			tables.forEach((table, i) => (table.rows = before[i]!));
			throw error;
		}
	}
}

/** A `TransactionHost` whose client is always `database` (for adapters used without CLS). */
export function memoryTransactionHost(database: MemoryPrisma): TransactionHost<never> {
	return { tx: database } as unknown as TransactionHost<never>;
}

export interface MemoryApp {
	/** Every domain event delivered (after commit), in order. */
	events: DomainEvent[];
	get<T>(token: Type<T> | (abstract new (...args: never[]) => T)): T;
	close(): Promise<void>;
}

/**
 * A Nest application context with `providers`, the configuration, the event bus and the audit log
 * service, where `@Transactional()` runs over `database`.
 */
export async function startMemoryApp(
	database: MemoryPrisma,
	providers: Provider[]
): Promise<MemoryApp> {
	const databaseModule: DynamicModule = {
		module: class MemoryPrismaModule {},
		providers: [{ provide: MemoryPrisma, useValue: database }],
		exports: [MemoryPrisma]
	};
	const root: DynamicModule = {
		module: class MemoryAppModule {},
		imports: [
			ClsModule.forRoot({
				global: true,
				plugins: [
					new ClsPluginTransactional({
						imports: [databaseModule],
						adapter: new TransactionalAdapterPrisma({ prismaInjectionToken: MemoryPrisma })
					})
				]
			})
		],
		providers: [
			{ provide: APP_CONFIG, useValue: testConfig() },
			EventBus,
			AuditLogService,
			...providers
		]
	};
	const app: INestApplicationContext = await NestFactory.createApplicationContext(root, {
		logger: false
	});
	const events: DomainEvent[] = [];
	app.get(EventBus).subscribeAll((event) => {
		events.push(event);
	});
	return { events, get: (token) => app.get(token as Type), close: () => app.close() };
}

/** The principal the auth guard builds for `user`. */
export function principalOf(user: UserRecord): Principal {
	return {
		id: user.id,
		role: user.role,
		displayName: user.displayName,
		isAdmin: user.role === 'ADMIN'
	};
}

/** What a call answers when it fails with an `AppError`; anything else fails the test. */
export async function failure(promise: Promise<unknown>) {
	const error = await promise.then(
		() => null,
		(e: unknown) => e
	);
	if (!(error instanceof AppError)) throw new Error(`Expected an AppError, got ${String(error)}`);
	return { code: error.code, message: error.message, fieldErrors: error.fieldErrors };
}
