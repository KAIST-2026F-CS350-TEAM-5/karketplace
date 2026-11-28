import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { PrismaService } from '../../src/common/persistence/prisma.service.js';
import { ObjectStorage } from '../../src/infrastructure/storage/object-storage.port.js';
import { VALKEY } from '../../src/infrastructure/valkey/valkey.providers.js';
import { HealthController } from '../../src/modules/health/health.controller.js';
import { startTestApp, type TestApp } from './support/http-app.js';

type Probe = () => Promise<unknown>;

/** How each fake dependency answers its probe; reset to "up" before every test. */
const probes: { database: Probe; valkey: Probe; storage: Probe } = {
	database: async () => [{ '?column?': 1 }],
	valkey: async () => 'PONG',
	storage: async () => undefined
};
const up = { ...probes };
const down = async () => {
	throw new Error('connect ECONNREFUSED');
};

const fakePrisma = { $queryRaw: () => probes.database() };
const fakeValkey = { ping: () => probes.valkey() };
const fakeStorage = { ping: () => probes.storage() };

let api: TestApp;

beforeAll(async () => {
	api = await startTestApp({
		controllers: [HealthController],
		providers: [
			{ provide: PrismaService, useValue: fakePrisma },
			{ provide: VALKEY, useValue: fakeValkey },
			{ provide: ObjectStorage, useValue: fakeStorage }
		]
	});
});

afterAll(async () => {
	await api.close();
});

beforeEach(() => {
	Object.assign(probes, up);
});

async function health() {
	const response = await fetch(`${api.origin}/api/v1/health`);
	return { status: response.status, body: (await response.json()) as unknown };
}

describe('NFR-QUAL-07: the health endpoint reports the database, Valkey and object storage', () => {
	it('answers 200 with every dependency up', async () => {
		expect(await health()).toEqual({
			status: 200,
			body: { data: { status: 'ok', database: 'up', valkey: 'up', storage: 'up' } }
		});
	});

	it.each(['database', 'valkey', 'storage'] as const)(
		'answers 503 and names %s when it is down',
		async (name) => {
			probes[name] = down;

			const { status, body } = await health();

			expect(status).toBe(503);
			expect(body).toEqual({
				data: {
					status: 'degraded',
					database: 'up',
					valkey: 'up',
					storage: 'up',
					[name]: 'down'
				}
			});
		}
	);

	it('reports every dependency that is down', async () => {
		probes.database = down;
		probes.storage = down;

		expect(await health()).toEqual({
			status: 503,
			body: { data: { status: 'degraded', database: 'down', valkey: 'up', storage: 'down' } }
		});
	});

	it(
		'gives up on a dependency that does not answer within 2 seconds',
		{ timeout: 10_000 },
		async () => {
			probes.valkey = () => new Promise(() => {});
			const started = Date.now();

			const { status, body } = await health();

			expect(status).toBe(503);
			expect(body).toMatchObject({ data: { valkey: 'down', database: 'up' } });
			expect(Date.now() - started).toBeLessThan(4000);
		}
	);

	it('recovers on the next call once the dependency is back', async () => {
		probes.valkey = down;
		expect((await health()).status).toBe(503);

		probes.valkey = up.valkey;
		expect((await health()).status).toBe(200);
	});
});
