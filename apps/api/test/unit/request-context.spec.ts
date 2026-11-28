import { Body, Controller, Get, Post } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { currentRequestId } from '../../src/common/http/request-context.js';
import { APP_ORIGIN, startTestApp, type TestApp } from './support/http-app.js';

@Controller('probe')
class ProbeController {
	@Get('whoami')
	whoami(): { requestId: string | undefined } {
		return { requestId: currentRequestId() };
	}

	@Post('login')
	login(@Body() _body: unknown): string {
		return 'ok';
	}
}

let api: TestApp;

beforeAll(async () => {
	api = await startTestApp({ controllers: [ProbeController] });
});

afterAll(async () => {
	await api.close();
});

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** The access-log line of one request, once the response has finished. */
async function accessLine(requestId: string): Promise<string> {
	return vi.waitFor(() => {
		const line = api.logs.find(
			(entry) => entry.context === 'Http' && entry.text.includes(`id=${requestId}`)
		);
		if (!line) throw new Error(`no access-log line for ${requestId}`);
		return line.text;
	});
}

describe('NFR-QUAL-03: every response carries X-Request-Id', () => {
	it('makes a new id when the request brings none', async () => {
		const first = await fetch(`${api.origin}/api/v1/probe/whoami`);
		const second = await fetch(`${api.origin}/api/v1/no/such/route`);

		expect(first.headers.get('x-request-id')).toMatch(UUID);
		expect(second.headers.get('x-request-id')).toMatch(UUID);
		expect(first.headers.get('x-request-id')).not.toBe(second.headers.get('x-request-id'));
	});

	it('keeps a well-formed id from the proxy and echoes it', async () => {
		const response = await fetch(`${api.origin}/api/v1/probe/whoami`, {
			headers: { 'x-request-id': 'edge-7f3a9c21.b' }
		});

		expect(response.headers.get('x-request-id')).toBe('edge-7f3a9c21.b');
	});

	it.each([
		['too short', 'abc'],
		['with spaces', 'abc def ghi jkl'],
		['too long', 'a'.repeat(65)],
		['with markup', '<script>alert(1)</script>']
	])('replaces an id that is %s', async (_case, id) => {
		const response = await fetch(`${api.origin}/api/v1/probe/whoami`, {
			headers: { 'x-request-id': id }
		});

		expect(response.headers.get('x-request-id')).toMatch(UUID);
	});

	it('is the id the rest of the request sees (audit entries, logs)', async () => {
		const response = await fetch(`${api.origin}/api/v1/probe/whoami`);

		expect(await response.json()).toEqual({
			data: { requestId: response.headers.get('x-request-id') }
		});
	});
});

describe('NFR-SEC-01: the access log is one line per request without private data', () => {
	it('logs method, path, status, duration and request id', async () => {
		const response = await fetch(`${api.origin}/api/v1/probe/whoami`);
		const requestId = response.headers.get('x-request-id')!;

		expect(await accessLine(requestId)).toMatch(
			new RegExp(`^GET /api/v1/probe/whoami 200 \\d+\\.\\dms id=${requestId}`)
		);
	});

	it('logs failures the same way', async () => {
		const response = await fetch(`${api.origin}/api/v1/no/such/route`);
		const requestId = response.headers.get('x-request-id')!;

		expect(await accessLine(requestId)).toMatch(/^GET \/api\/v1\/no\/such\/route 404 /);
	});

	it('never logs the query string, the body or the cookies', async () => {
		const response = await fetch(
			`${api.origin}/api/v1/probe/login?code=839201&email=a%40kaist.ac.kr`,
			{
				method: 'POST',
				headers: {
					origin: APP_ORIGIN,
					cookie: 'access_token=eyJhbGciOiJkaXIi.secret-token',
					'content-type': 'application/json'
				},
				body: JSON.stringify({ email: 'a@kaist.ac.kr', password: 'Password123!' })
			}
		);
		const requestId = response.headers.get('x-request-id')!;

		expect(await accessLine(requestId)).toMatch(/^POST \/api\/v1\/probe\/login 201 /);
		const everything = api.logs.map((entry) => entry.text).join('\n');
		for (const secret of ['839201', 'kaist.ac.kr', 'Password123!', 'secret-token', '?']) {
			expect(everything).not.toContain(secret);
		}
	});
});
