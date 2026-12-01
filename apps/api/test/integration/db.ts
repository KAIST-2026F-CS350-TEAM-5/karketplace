/**
 * Helpers for the integration suites: a Prisma client on the test database, the stand-in
 * `TransactionHost` the repositories read their client from, emptying the tables between tests,
 * and the few rows the suites start from.
 */
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../../src/generated/prisma/client.js';

export function createClient(): PrismaClient {
	return new PrismaClient({
		adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! })
	});
}

/** Repositories read `txHost.tx`; outside Nest they get a client or a transaction client. */
export function hostFor(tx: unknown): never {
	return { tx } as never;
}

/** Empty every application table; the migration history stays. */
export async function resetDatabase(db: PrismaClient): Promise<void> {
	const rows = await db.$queryRaw<{ tablename: string }[]>`
		SELECT tablename FROM pg_tables
		WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
	if (rows.length === 0) return;
	const list = rows.map((r) => `"public"."${r.tablename.replaceAll('"', '""')}"`).join(', ');
	await db.$executeRawUnsafe(`TRUNCATE TABLE ${list} RESTART IDENTITY CASCADE`);
}

export function createUser(db: PrismaClient, name: string) {
	return db.user.create({
		data: {
			email: `${name}@kaist.ac.kr`,
			passwordHash: 'not-a-real-hash',
			displayName: name,
			status: 'ACTIVE',
			verifiedAt: new Date()
		}
	});
}

export function createListing(db: PrismaClient, ownerId: string) {
	return db.listing.create({
		data: {
			ownerId,
			title: 'Desk lamp',
			category: 'DORM_ESSENTIALS',
			description: 'Works fine.',
			condition: 'USED',
			exchangeType: 'SALE',
			price: 5000,
			sortPrice: 5000
		}
	});
}

export function createRequest(db: PrismaClient, requesterId: string) {
	return db.itemRequest.create({
		data: { requesterId, description: 'Any lamp for a small desk.' }
	});
}
