import { All, Controller, HttpCode } from '@nestjs/common';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { APP_ORIGIN, startTestApp, type TestApp } from './support/http-app.js';

const SECOND_ORIGIN = 'https://karketplace.example';
const FOREIGN_ORIGIN = 'https://evil.example';

let handled = 0;

@Controller('probe')
class ProbeController {
	@All('change')
	@HttpCode(200)
	change(): string {
		handled += 1;
		return 'changed';
	}
}

let api: TestApp;

beforeAll(async () => {
	api = await startTestApp({
		controllers: [ProbeController],
		env: { APP_ORIGIN: `${APP_ORIGIN}, ${SECOND_ORIGIN}/` }
	});
});

afterAll(async () => {
	await api.close();
});

beforeEach(() => {
	handled = 0;
});

function send(method: string, headers: Record<string, string> = {}) {
	return fetch(`${api.origin}/api/v1/probe/change`, { method, headers });
}

describe('NFR-SEC-03: unsafe requests from another origin are refused', () => {
	it.each(['POST', 'PUT', 'PATCH', 'DELETE'])(
		'refuses %s with a foreign Origin before the handler runs',
		async (method) => {
			const response = await send(method, { origin: FOREIGN_ORIGIN });

			expect(response.status).toBe(403);
			expect(await response.json()).toMatchObject({
				error: {
					code: 'FORBIDDEN',
					message: 'This request came from another site and was blocked.'
				}
			});
			expect(handled).toBe(0);
		}
	);

	it('refuses an opaque "null" Origin', async () => {
		const response = await send('POST', { origin: 'null' });

		expect(response.status).toBe(403);
		expect(handled).toBe(0);
	});

	it.each([APP_ORIGIN, SECOND_ORIGIN])('lets an unsafe request from %s through', async (origin) => {
		const response = await send('POST', { origin });

		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({ data: 'changed' });
		expect(handled).toBe(1);
	});

	it('falls back to the Referer when there is no Origin', async () => {
		const foreign = await send('POST', { referer: `${FOREIGN_ORIGIN}/listings/new` });
		const malformed = await send('POST', { referer: 'not a url' });
		const own = await send('POST', { referer: `${APP_ORIGIN}/listings/new?x=1` });

		expect(foreign.status).toBe(403);
		expect(malformed.status).toBe(403);
		expect(own.status).toBe(200);
		expect(handled).toBe(1);
	});

	it('lets a request with neither Origin nor Referer through (not a browser)', async () => {
		const response = await send('POST');

		expect(response.status).toBe(200);
		expect(handled).toBe(1);
	});

	it.each(['GET', 'HEAD', 'OPTIONS'])('does not check the Origin of %s', async (method) => {
		const response = await send(method, { origin: FOREIGN_ORIGIN });

		expect(response.status).toBe(200);
		expect(handled).toBe(1);
	});
});
