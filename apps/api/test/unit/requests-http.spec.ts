/**
 * The item request routes through the real HTTP pipeline (origin check, `AuthGuard`, the contract
 * interceptor, the exception filter) with the services over the memory database. Only calls that
 * open no database transaction are made: the test app's transactions would go to a PostgreSQL that
 * is not there.
 */
import { randomUUID } from 'node:crypto';
import { APP_GUARD } from '@nestjs/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AuditLogService } from '../../src/common/audit/audit-log.service.js';
import { AuthGuard } from '../../src/modules/auth/auth.guard.js';
import { ItemRequestRepository } from '../../src/modules/requests/item-request.repository.js';
import { PrismaItemRequestRepository } from '../../src/modules/requests/prisma-item-request.repository.js';
import { RequestsController } from '../../src/modules/requests/requests.controller.js';
import type { UserRecord } from '../../src/modules/users/user.repository.js';
import { startTestApp, type TestApp } from './support/http-app.js';
import { caller, cookieFor, error } from './support/http-client.js';
import { memoryTransactionHost } from './support/memory-app.js';
import { requestFakes, requestProviders, type RequestFakes } from './support/requests.js';

const fakes: RequestFakes = requestFakes();
let api: TestApp;
const call = caller(() => api);
let kim: UserRecord;
let lee: UserRecord;

beforeAll(async () => {
	api = await startTestApp({
		controllers: [RequestsController],
		providers: [
			...requestProviders(fakes),
			// The adapter over the memory database instead of the test app's (absent) PostgreSQL.
			{
				provide: ItemRequestRepository,
				useValue: new PrismaItemRequestRepository(memoryTransactionHost(fakes.database))
			},
			{ provide: AuditLogService, useValue: { hasEntry: async () => false } },
			{ provide: APP_GUARD, useClass: AuthGuard }
		]
	});
	kim = fakes.users.add({ email: 'kim@kaist.ac.kr', displayName: 'Kim Requester' });
	lee = fakes.users.add({ email: 'lee@kaist.ac.kr' });
});

afterAll(async () => {
	await api.close();
});

/** The status and body of a call, for comparing whole answers. */
async function answer(...args: Parameters<typeof call>) {
	const { status, body } = await call(...args);
	return { status, body };
}

const stored = (fields: Record<string, unknown> = {}) =>
	fakes.database.itemRequest.insert({
		requesterId: kim.id,
		title: 'Desk lamp wanted',
		description: 'Any lamp for a small desk.',
		...fields
	});

describe('FR-AUTH-07: the request routes refuse a caller without a session', () => {
	it('answers UNAUTHENTICATED on each of them and stores nothing', async () => {
		const id = stored().id;
		const before = fakes.database.itemRequest.rows.length;
		const json = { description: 'A charger.' };
		for (const [method, path, body] of [
			['GET', '/requests'],
			['GET', `/requests/${id}`],
			['POST', '/requests', json],
			['PATCH', `/requests/${id}`, json],
			['POST', `/requests/${id}/fulfill`],
			['POST', `/requests/${id}/cancel`],
			['DELETE', `/requests/${id}`]
		] as const) {
			const response = await call(path, { method, ...(body ? { json: body } : {}) });
			expect(response.status, `${method} ${path}`).toBe(401);
			expect(response.body).toMatchObject({ error: { code: 'UNAUTHENTICATED' } });
		}
		expect(fakes.database.itemRequest.rows.length).toBe(before);
		expect(fakes.database.itemRequest.find({ id })).toMatchObject({ status: 'ACTIVE' });
	});
});

describe('FR-REQ-02: a request with invalid fields is refused field by field before anything is stored', () => {
	it('answers the summary and one message per field, on create and on edit', async () => {
		const cookie = await cookieFor(kim);
		const id = stored().id;
		const before = fakes.database.itemRequest.rows.length;
		const json = { title: 't'.repeat(81), maxPrice: -5, deadline: '2026-02-30', category: 'CARS' };

		for (const [method, path] of [
			['POST', '/requests'],
			['PATCH', `/requests/${id}`]
		] as const) {
			expect(await answer(path, { method, cookie, json })).toEqual({
				status: 400,
				body: error('VALIDATION', 'Check the highlighted fields.', {
					fieldErrors: {
						title: 'Keep the title under 80 characters.',
						description: 'Describe what you are looking for.',
						category: 'Choose a valid category.',
						maxPrice: 'Enter a whole-won budget from ₩0 to ₩10,000,000.',
						deadline: 'Choose a valid date.'
					}
				})
			});
		}
		expect(fakes.database.itemRequest.rows.length).toBe(before);
		expect(fakes.database.itemRequest.find({ id })).toMatchObject({ title: 'Desk lamp wanted' });
	});

	it('refuses a deadline before today in Korea', async () => {
		const response = await answer('/requests', {
			method: 'POST',
			cookie: await cookieFor(kim),
			json: { description: 'A charger.', deadline: '2020-01-01' }
		});

		expect(response).toEqual({
			status: 400,
			body: error('VALIDATION', 'Check the highlighted fields.', {
				fieldErrors: { deadline: 'Choose today or a future date in Korea time.' }
			})
		});
	});
});

describe('FR-REQ-09: the board reads a page of requests with a cursor', () => {
	it('answers the page envelope the web client follows', async () => {
		const cookie = await cookieFor(lee);
		const first = await call('/requests?limit=1&sort=deadline', { cookie });

		expect(first.status).toBe(200);
		const page = first.body as { data: { id: string }[]; page: { nextCursor: string | null } };
		expect(page.data).toHaveLength(1);
		expect(page.page.nextCursor).toEqual(expect.any(String));
		const next = await call(
			`/requests?limit=1&sort=deadline&cursor=${encodeURIComponent(page.page.nextCursor!)}`,
			{ cookie }
		);
		expect(next.status).toBe(200);
		expect((next.body as typeof page).data[0]?.id).not.toBe(page.data[0]?.id);
	});

	it('answers a bad filter, sort or cursor with its first problem and no field errors', async () => {
		const cookie = await cookieFor(lee);
		for (const [search, message] of [
			['sort=oldest', 'Choose a valid sort order.'],
			['desiredCondition=BROKEN', 'Choose a valid condition.'],
			['limit=500', 'Use a page size from 1 to 100.'],
			['cursor=not-a-cursor', 'This page link is not valid.']
		] as const)
			expect(await answer(`/requests?${search}`, { cookie }), search).toEqual({
				status: 400,
				body: error('VALIDATION', message)
			});
	});
});

describe('SDD 5.4.2: a student opens a request by its id', () => {
	it('reads it, and answers NOT_FOUND for an unknown or malformed id', async () => {
		const cookie = await cookieFor(lee);
		const request = stored({ maxPrice: 0, deadline: new Date('2098-11-21T00:00:00.000Z') });

		expect(await answer(`/requests/${request.id}`, { cookie })).toEqual({
			status: 200,
			body: {
				data: {
					id: request.id,
					requester: { id: kim.id, displayName: 'Kim Requester' },
					title: 'Desk lamp wanted',
					description: 'Any lamp for a small desk.',
					category: null,
					maxPrice: 0,
					desiredCondition: null,
					deadline: '2098-11-21',
					status: 'ACTIVE',
					closeReason: null,
					createdAt: request.createdAt.toISOString(),
					updatedAt: request.updatedAt.toISOString()
				}
			}
		});
		for (const id of [randomUUID(), 'not-an-id'])
			expect(await answer(`/requests/${id}`, { cookie })).toEqual({
				status: 404,
				body: error('NOT_FOUND', 'This request does not exist.')
			});
	});
});
