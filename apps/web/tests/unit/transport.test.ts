import assert from 'node:assert/strict';
import test from 'node:test';
import { Transport } from '../../src/lib/gateway/transport.ts';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

test('read URLs encode filters and use same-origin cookies with no cache', async () => {
	const calls: { url: string; init?: RequestInit }[] = [];
	const transport = new Transport({
		prefix: '/preview/api/v1',
		fetch: async (input, init) => {
			calls.push({ url: String(input), init });
			return json({ data: { id: 'one' } });
		}
	});
	assert.deepEqual(
		await transport.request({
			path: '/listings',
			query: { q: 'a&b', price: 0, free: false, skip: undefined }
		}),
		{ ok: true, data: { id: 'one' } }
	);
	assert.equal(calls.length, 1);
	assert.equal(calls[0].url, '/preview/api/v1/listings?q=a%26b&price=0&free=false');
	assert.equal(calls[0].init?.credentials, 'same-origin');
	assert.equal(calls[0].init?.cache, 'no-store');
});

test('field errors and retry delays survive the wire boundary', async () => {
	const error = {
		code: 'VALIDATION',
		message: 'Check the title',
		fieldErrors: { title: 'Required' },
		retryAfter: 7
	};
	const transport = new Transport({ fetch: async () => json({ error }, 400) });
	assert.deepEqual(await transport.request({ path: '/listings' }), { ok: false, error });
});

test('proxy and malformed error responses use safe status messages', async () => {
	const proxy = new Transport({
		fetch: async () =>
			new Response('<h1>private proxy detail</h1>', {
				status: 429,
				headers: { 'Retry-After': '12' }
			})
	});
	const result = await proxy.request({ path: '/listings' });
	assert.equal(result.ok, false);
	if (!result.ok) {
		assert.equal(result.error.code, 'RATE_LIMITED');
		assert.equal(result.error.retryAfter, 12);
		assert.ok(!result.error.message.includes('private'));
	}
	const invalid = new Transport({
		fetch: async () => json({ error: { code: 'toString', message: 'private detail' } }, 500)
	});
	const bad = await invalid.request({ path: '/listings' });
	assert.ok(!bad.ok && bad.error.code === 'UNKNOWN' && !bad.error.message.includes('private'));
});

test('page reads retain the cursor and never silently aggregate or truncate', async () => {
	let calls = 0;
	const page = { data: [{ id: 'one' }], page: { nextCursor: 'next-page' } };
	const transport = new Transport({
		fetch: async () => {
			calls++;
			return json(page);
		}
	});
	assert.deepEqual(await transport.page({ path: '/listings' }), { ok: true, data: page });
	assert.equal(calls, 1);
});

test('invalid successes fail safely and empty responses are explicit', async () => {
	const malformed = new Transport({ fetch: async () => json({ wrong: 'shape' }) });
	assert.equal((await malformed.request({ path: '/listings' })).ok, false);
	const empty = new Transport({ fetch: async () => new Response(null, { status: 204 }) });
	assert.deepEqual(await empty.empty({ path: '/me', method: 'DELETE' }), { ok: true, data: null });
	assert.equal((await empty.request({ path: '/me' })).ok, false);
});

test('writes send the version and JSON once and are never automatically replayed', async () => {
	let calls = 0;
	const transport = new Transport({
		fetch: async (_input, init) => {
			calls++;
			assert.equal(new Headers(init?.headers).get('If-Match'), '"4"');
			assert.equal(init?.body, '{"title":"A"}');
			assert.equal(init?.signal, undefined);
			throw new Error('raw network exception');
		}
	});
	const result = await transport.request({
		path: '/listings/one',
		method: 'PATCH',
		version: 4,
		body: { title: 'A' }
	});
	assert.ok(!result.ok && result.error.code === 'NETWORK');
	assert.equal(calls, 1);
});

test('uploads keep the file in a browser-generated multipart body', async () => {
	const body = new FormData();
	body.set('file', new File(['photo fixture'], 'lamp.png', { type: 'image/png' }));
	const requests: Request[] = [];
	const transport = new Transport({
		fetch: async (_url, init) => {
			assert.equal(new Headers(init?.headers).get('Content-Type'), null);
			requests.push(new Request('http://localhost/api/v1/uploads/images', init));
			return json({ data: { id: 'uploaded' } }, 201);
		}
	});
	assert.deepEqual(await transport.request({ path: '/uploads/images', method: 'POST', body }), {
		ok: true,
		data: { id: 'uploaded' }
	});
	const [request] = requests;
	assert.ok(request);
	assert.match(request.headers.get('content-type') ?? '', /^multipart\/form-data; boundary=/);
	const file = (await request.formData()).get('file');
	assert.ok(file instanceof File);
	assert.equal(file.name, 'lamp.png');
	assert.equal(file.type, 'image/png');
	assert.equal(await file.text(), 'photo fixture');
});

test('read timeout aborts the request without exposing its exception', async () => {
	const transport = new Transport({
		readTimeoutMs: 5,
		fetch: async (_input, init) =>
			new Promise<Response>((_resolve, reject) => {
				const timer = setTimeout(() => reject(new Error('timeout did not abort')), 200);
				init?.signal?.addEventListener(
					'abort',
					() => {
						clearTimeout(timer);
						reject(new Error('aborted'));
					},
					{ once: true }
				);
			})
	});
	const result = await transport.request({ path: '/listings' });
	assert.ok(!result.ok && result.error.code === 'NETWORK');
});

test('invalid base paths and concurrency values are rejected before sending', async () => {
	let calls = 0;
	const fetchImpl: typeof fetch = async () => {
		calls++;
		return json({ data: null });
	};
	const external = new Transport({ prefix: '//example.test/api', fetch: fetchImpl });
	assert.equal((await external.request({ path: '/me' })).ok, false);
	const transport = new Transport({ fetch: fetchImpl });
	assert.equal((await transport.request({ path: '/me', version: -1 })).ok, false);
	assert.equal(calls, 0);
});
