import { Controller } from '@nestjs/common';
import {
	PageQuerySchema,
	type PageQuery,
	type RouteBodyOutput,
	type RouteSpec
} from '@karketplace/contracts';
import * as v from 'valibot';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Endpoint } from '../../src/common/http/endpoint.decorator.js';
import {
	IdParam,
	IfMatchVersion,
	NIL_UUID,
	ValidBody,
	ValidQuery
} from '../../src/common/http/params.js';
import { withStatus } from '../../src/common/http/with-status.js';
import type { Page } from '../../src/common/persistence/pagination.js';
import { APP_ORIGIN, startTestApp, type TestApp } from './support/http-app.js';

/* Routes declared the way the shared table declares them (the table itself is still empty). */

const ThingBody = v.object({
	title: v.pipe(v.string('Enter a title.'), v.trim(), v.nonEmpty('Enter a title.')),
	price: v.optional(v.pipe(v.number('Enter a whole number.'), v.integer('Enter a whole number.')))
});

const createThing = {
	method: 'POST',
	path: '/things',
	auth: 'user',
	status: 201,
	response: 'data',
	body: ThingBody,
	validation: { message: 'Check the highlighted fields.', fieldErrors: true },
	errors: ['VALIDATION']
} as const satisfies RouteSpec;

const createThingQuietly = {
	...createThing,
	path: '/quiet-things',
	validation: { message: 'Check the highlighted fields.', fieldErrors: false }
} as const satisfies RouteSpec;

const openThing = { ...createThing, path: '/things/open' } as const satisfies RouteSpec;

const listThings = {
	method: 'GET',
	path: '/things',
	auth: 'user',
	status: 200,
	response: 'page',
	query: PageQuerySchema,
	errors: ['VALIDATION']
} as const satisfies RouteSpec;

const getThing = {
	method: 'GET',
	path: '/things/:id',
	auth: 'user',
	status: 200,
	response: 'data',
	etag: true,
	errors: ['NOT_FOUND']
} as const satisfies RouteSpec;

const updateThing = {
	method: 'PATCH',
	path: '/things/:id',
	auth: 'user',
	status: 200,
	response: 'data',
	body: ThingBody,
	ifMatch: true,
	etag: true,
	errors: ['VALIDATION', 'CONFLICT']
} as const satisfies RouteSpec;

const deleteThing = {
	method: 'DELETE',
	path: '/things/:id',
	auth: 'user',
	status: 204,
	response: 'none',
	errors: ['NOT_FOUND']
} as const satisfies RouteSpec;

/** What the handlers received, for the assertions. */
let received: unknown[] = [];

@Controller()
class ThingsController {
	@Endpoint(createThing)
	create(@ValidBody() body: RouteBodyOutput<typeof createThing>) {
		received.push(body);
		return { id: 'thing-1', ...body };
	}

	@Endpoint(createThingQuietly)
	createQuietly(@ValidBody() body: RouteBodyOutput<typeof createThingQuietly>) {
		received.push(body);
		return { id: 'thing-1' };
	}

	@Endpoint(openThing)
	open(@ValidBody() body: RouteBodyOutput<typeof openThing>) {
		received.push(body);
		return withStatus(200, { id: 'thing-1', existed: true });
	}

	@Endpoint(listThings)
	list(@ValidQuery() query: PageQuery): Page<{ id: string }> {
		received.push(query);
		return { items: [{ id: 'thing-1' }, { id: 'thing-2' }], nextCursor: 'next-page' };
	}

	@Endpoint(getThing)
	get(@IdParam('id') id: string) {
		received.push(id);
		return { id, version: 3 };
	}

	@Endpoint(updateThing)
	update(
		@IdParam('id') id: string,
		@ValidBody() body: RouteBodyOutput<typeof updateThing>,
		@IfMatchVersion() version: number | null
	) {
		received.push({ id, body, version });
		return { id, version: (version ?? 0) + 1 };
	}

	@Endpoint(deleteThing)
	remove(@IdParam('id') id: string): void {
		received.push(id);
	}
}

let api: TestApp;

beforeAll(async () => {
	api = await startTestApp({ controllers: [ThingsController] });
});

afterAll(async () => {
	await api.close();
});

beforeEach(() => {
	received = [];
});

const ID = '6f1c2b7e-3a4d-4e5f-8a9b-0c1d2e3f4a5b';

function call(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
	return fetch(`${api.origin}/api/v1${path}`, {
		method,
		headers: {
			origin: APP_ORIGIN,
			...(body === undefined ? {} : { 'content-type': 'application/json' }),
			...headers
		},
		body: body === undefined ? undefined : JSON.stringify(body)
	});
}

describe('NFR-SEC-02: request fields are checked against the route schema before the handler runs', () => {
	it('answers VALIDATION with the route summary and one message per field', async () => {
		const response = await call('POST', '/things', { title: '   ', price: 1.5 });

		expect(response.status).toBe(400);
		expect(await response.json()).toEqual({
			error: {
				code: 'VALIDATION',
				message: 'Check the highlighted fields.',
				fieldErrors: { title: 'Enter a title.', price: 'Enter a whole number.' },
				requestId: response.headers.get('x-request-id')
			}
		});
		expect(received).toEqual([]);
	});

	it('answers with the first issue only when the route shows no field messages', async () => {
		const response = await call('POST', '/quiet-things', { title: ' ' });

		expect(response.status).toBe(400);
		const body = (await response.json()) as { error: Record<string, unknown> };
		expect(body.error).toMatchObject({ code: 'VALIDATION', message: 'Enter a title.' });
		expect(body.error).not.toHaveProperty('fieldErrors');
		expect(received).toEqual([]);
	});

	it('treats a missing body as an empty object', async () => {
		const response = await call('POST', '/things');

		expect(response.status).toBe(400);
		expect(await response.json()).toMatchObject({
			error: { code: 'VALIDATION', fieldErrors: { title: expect.any(String) } }
		});
		expect(received).toEqual([]);
	});

	it('checks the query string too', async () => {
		const response = await call('GET', '/things?limit=500');

		expect(response.status).toBe(400);
		expect(await response.json()).toMatchObject({
			error: { code: 'VALIDATION', fieldErrors: { limit: 'Use a page size from 1 to 100.' } }
		});
		expect(received).toEqual([]);
	});

	it('hands the handler the parsed output: trimmed, numbers parsed, unknown keys dropped', async () => {
		await call('POST', '/things', { title: '  Desk lamp ', role: 'ADMIN' });
		await call('GET', '/things?limit=5&sort=price');

		expect(received).toEqual([{ title: 'Desk lamp' }, { limit: 5 }]);
	});

	it('turns a malformed path id into the nil UUID, so the lookup finds nothing', async () => {
		await call('GET', '/things/not-a-uuid');
		await call('GET', `/things/${ID.toUpperCase()}`);

		expect(received).toEqual([NIL_UUID, ID]);
	});

	it('reads the version a client sends in If-Match', async () => {
		await call('PATCH', `/things/${ID}`, { title: 'Lamp' }, { 'if-match': 'W/"3"' });
		await call('PATCH', `/things/${ID}`, { title: 'Lamp' });

		expect(received).toEqual([
			{ id: ID, body: { title: 'Lamp' }, version: 3 },
			{ id: ID, body: { title: 'Lamp' }, version: null }
		]);
	});
});

describe('SDD 5.4.1: contract routes answer with the success envelopes', () => {
	it('wraps one item as { data } with the route status', async () => {
		const response = await call('POST', '/things', { title: 'Desk lamp', price: 5000 });

		expect(response.status).toBe(201);
		expect(await response.json()).toEqual({
			data: { id: 'thing-1', title: 'Desk lamp', price: 5000 }
		});
	});

	it('wraps a page as { data, page: { nextCursor } }', async () => {
		const response = await call('GET', '/things');

		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({
			data: [{ id: 'thing-1' }, { id: 'thing-2' }],
			page: { nextCursor: 'next-page' }
		});
		expect(received).toEqual([{ limit: 20 }]);
	});

	it('answers 204 without a body for routes that return nothing', async () => {
		const response = await call('DELETE', `/things/${ID}`);

		expect(response.status).toBe(204);
		expect(await response.text()).toBe('');
	});

	it('sets ETag from the returned version on etag routes', async () => {
		const read = await call('GET', `/things/${ID}`);
		const updated = await call('PATCH', `/things/${ID}`, { title: 'Lamp' }, { 'if-match': '"3"' });

		expect(read.headers.get('etag')).toBe('"3"');
		expect(await read.json()).toEqual({ data: { id: ID, version: 3 } });
		expect(updated.headers.get('etag')).toBe('"4"');
	});

	it('sends no ETag on routes without one, and none computed from the body', async () => {
		const response = await call('POST', '/things', { title: 'Desk lamp' });

		expect(response.headers.get('etag')).toBeNull();
	});

	it('lets a handler answer another success status with withStatus', async () => {
		const response = await call('POST', '/things/open', { title: 'Desk lamp' });

		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({ data: { id: 'thing-1', existed: true } });
	});
});
