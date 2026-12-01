/**
 * The item request row lock on PostgreSQL. `lockById` takes `SELECT … FOR UPDATE`, so a second
 * change to the same request waits until the first one commits and then reads its result. The
 * unit suites run over a stand-in that answers the lock without locking, so they cannot show this.
 */
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { PrismaItemRequestRepository } from '../../src/modules/requests/prisma-item-request.repository.js';
import { createClient, createRequest, createUser, hostFor, resetDatabase } from './db.js';

const db = createClient();

afterAll(async () => {
	await db.$disconnect();
});

beforeEach(async () => {
	await resetDatabase(db);
});

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('FR-REQ-05: changes to one request run one after the other', () => {
	it('makes a second change wait for the first and see the request as the first left it', async () => {
		const requester = await createUser(db, 'requester');
		const request = await createRequest(db, requester.id);
		const order: string[] = [];
		let firstHoldsLock!: () => void;
		const locked = new Promise<void>((resolve) => (firstHoldsLock = resolve));

		const first = db.$transaction(async (tx) => {
			await new PrismaItemRequestRepository(hostFor(tx)).lockById(request.id);
			firstHoldsLock();
			await pause(300);
			await tx.itemRequest.update({
				where: { id: request.id },
				data: { status: 'FULFILLED', closeReason: 'FULFILLED_BY_OWNER', closedAt: new Date() }
			});
			order.push('first committed');
		});
		await locked;
		const second = db.$transaction(async (tx) => {
			const seen = await new PrismaItemRequestRepository(hostFor(tx)).lockById(request.id);
			order.push('second locked');
			return seen;
		});

		const [, seen] = await Promise.all([first, second]);
		expect(order).toEqual(['first committed', 'second locked']);
		expect(seen).toMatchObject({ status: 'FULFILLED', closeReason: 'FULFILLED_BY_OWNER' });
	});

	it('answers null for a request that does not exist', async () => {
		expect(
			await new PrismaItemRequestRepository(hostFor(db)).lockById(
				'00000000-0000-4000-8000-000000000000'
			)
		).toBeNull();
	});
});
