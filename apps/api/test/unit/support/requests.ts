/**
 * The item request services as the app wires them, with their Prisma adapter running over
 * `RequestDatabase` (the `itemRequest` table as a `MemoryTable`, see `memory-table.ts`) and the
 * account fakes of `accounts.ts`. `startRequests` adds `@Transactional()` over the memory
 * database, which rolls its tables back when the method throws (`memory-app.ts`). The row lock the
 * repository takes is answered, but nothing is locked: serializing concurrent changes is
 * PostgreSQL's part, which unit tests cannot show.
 */
import { randomUUID } from 'node:crypto';
import type { Provider } from '@nestjs/common';
import { serviceToday, utcDateOf, utcMidnightOf, type IsoDate } from '@karketplace/contracts';
import type { ItemRequest } from '../../../src/generated/prisma/client.js';
import { ItemRequestRepository } from '../../../src/modules/requests/item-request.repository.js';
import { PrismaItemRequestRepository } from '../../../src/modules/requests/prisma-item-request.repository.js';
import { RequestStateService } from '../../../src/modules/requests/request-state.service.js';
import { RequestsService } from '../../../src/modules/requests/requests.service.js';
import { accountFakes, accountProviders, type AccountFakes } from './accounts.js';
import { MemoryPrisma, startMemoryApp, type MemoryApp } from './memory-app.js';
import { MemoryTable } from './memory-table.js';

/** A row of the `ItemRequest` table as Prisma reads it: the `DATE` deadline at midnight UTC. */
export type ItemRequestRow = ItemRequest;

/** The day `days` after today in Korea. */
export function dayFromToday(days: number): IsoDate {
	return utcDateOf(new Date(utcMidnightOf(serviceToday()).getTime() + days * 86_400_000));
}

const ROW_LOCK = 'SELECT id FROM "ItemRequest" WHERE id = ?::uuid FOR UPDATE';

/**
 * Stands in for `PrismaService`: the `itemRequest` table, and `auditLog` from `MemoryPrisma`. A
 * `$transaction` that throws puts both back as they were, as a rolled-back transaction does.
 */
export class RequestDatabase extends MemoryPrisma {
	readonly itemRequest = new MemoryTable<ItemRequestRow>(
		() => {
			const now = new Date();
			return {
				id: randomUUID(),
				title: null,
				category: null,
				maxPrice: null,
				desiredCondition: null,
				deadline: null,
				status: 'ACTIVE',
				closeReason: null,
				closedAt: null,
				createdAt: now,
				updatedAt: now
			};
		},
		{ updatedAt: 'updatedAt' }
	);

	/** The one raw query the repository sends: the row lock of `lockById` (nothing is locked). */
	async $queryRaw(sql: TemplateStringsArray, ...values: unknown[]): Promise<{ id: string }[]> {
		const text = sql.join('?').replace(/\s+/g, ' ').trim();
		if (text !== ROW_LOCK || values.length !== 1 || typeof values[0] !== 'string') {
			throw new Error(
				`RequestDatabase: unsupported query "${text}" with ${values.length} value(s)`
			);
		}
		const id = values[0];
		return this.itemRequest.find({ id }) ? [{ id }] : [];
	}
}

/* ------------------------------------------------------------------ wiring */

export interface RequestFakes extends AccountFakes {
	database: RequestDatabase;
}

export function requestFakes(): RequestFakes {
	return { ...accountFakes(), database: new RequestDatabase() };
}

/** The request services, as `RequestsModule` binds them, over `fakes`. */
export function requestProviders(fakes: RequestFakes): Provider[] {
	return [
		...accountProviders(fakes),
		{ provide: ItemRequestRepository, useClass: PrismaItemRequestRepository },
		RequestsService,
		RequestStateService
	];
}

export interface Requests extends RequestFakes, MemoryApp {}

/** A Nest application context with the request services over the memory database. */
export async function startRequests(): Promise<Requests> {
	const fakes = requestFakes();
	return { ...fakes, ...(await startMemoryApp(fakes.database, requestProviders(fakes))) };
}
