import { Body, Controller, Get, Post } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
	notFound,
	rateLimited,
	storageFull,
	validation
} from '../../src/common/errors/app-error.js';
import { APP_ORIGIN, startTestApp, type TestApp } from './support/http-app.js';

/** What a database driver error looks like from the outside (name and code are what matter). */
function prismaError(code: string): Error {
	return Object.assign(new Error(`Invalid invocation: ${code} on table "Listing"`), {
		name: 'PrismaClientKnownRequestError',
		code
	});
}

@Controller('probe')
class ProbeController {
	@Get('missing')
	missing(): never {
		throw notFound('This listing does not exist.');
	}

	@Get('invalid')
	invalid(): never {
		throw validation('Check the highlighted fields.', { title: 'Enter a title.' });
	}

	@Get('busy')
	busy(): never {
		throw rateLimited('Too many attempts. Try again later.', 30);
	}

	@Get('crash')
	crash(): never {
		throw new Error('connect ECONNREFUSED 10.0.0.5:5432 user=karketplace');
	}

	@Get('full')
	full(): never {
		throw storageFull(undefined, new Error('XMinioStorageFull: disk quota at 10.0.0.7'));
	}

	@Get('duplicate')
	duplicate(): never {
		throw prismaError('P2002');
	}

	@Get('gone')
	gone(): never {
		throw prismaError('P2025');
	}

	@Post('echo')
	echo(@Body() body: unknown): unknown {
		return body;
	}
}

let api: TestApp;

beforeAll(async () => {
	api = await startTestApp({ controllers: [ProbeController] });
});

afterAll(async () => {
	await api.close();
});

async function get(path: string) {
	const response = await fetch(`${api.origin}/api/v1${path}`);
	return { response, body: (await response.json()) as unknown };
}

describe('NFR-QUAL-03: every failure answers with the error envelope', () => {
	it('sends an AppError with its code, message, status and the request id', async () => {
		const { response, body } = await get('/probe/missing');

		const requestId = response.headers.get('x-request-id');
		expect(response.status).toBe(404);
		expect(body).toEqual({
			error: { code: 'NOT_FOUND', message: 'This listing does not exist.', requestId }
		});
		expect(requestId).toEqual(expect.any(String));
	});

	it('includes field errors when the AppError has them', async () => {
		const { response, body } = await get('/probe/invalid');

		expect(response.status).toBe(400);
		expect(body).toMatchObject({
			error: {
				code: 'VALIDATION',
				message: 'Check the highlighted fields.',
				fieldErrors: { title: 'Enter a title.' }
			}
		});
	});

	it('sets Retry-After and retryAfter on RATE_LIMITED', async () => {
		const { response, body } = await get('/probe/busy');

		expect(response.status).toBe(429);
		expect(response.headers.get('retry-after')).toBe('30');
		expect(body).toMatchObject({ error: { code: 'RATE_LIMITED', retryAfter: 30 } });
	});

	it('turns an unexpected error into UNKNOWN 500 without its details', async () => {
		const { response, body } = await get('/probe/crash');

		expect(response.status).toBe(500);
		expect(body).toEqual({
			error: {
				code: 'UNKNOWN',
				message: 'Something went wrong. Try again.',
				requestId: response.headers.get('x-request-id')
			}
		});
		expect(JSON.stringify(body)).not.toContain('ECONNREFUSED');
	});

	it('logs an unexpected error on the server with the route and request id', async () => {
		const { response } = await get('/probe/crash?email=a%40kaist.ac.kr');

		const requestId = response.headers.get('x-request-id');
		const line = api.logs.find(
			(entry) => entry.level === 'error' && entry.text.includes(`id=${requestId}`)
		);
		expect(line?.text).toContain(`Unhandled error on GET /api/v1/probe/crash id=${requestId}`);
		expect(line?.text).toContain('ECONNREFUSED');
		expect(line?.text).not.toContain('kaist.ac.kr');
	});

	it('keeps the cause of an AppError in the server log only', async () => {
		const { response, body } = await get('/probe/full?code=839201');

		expect(response.status).toBe(507);
		expect(body).toMatchObject({
			error: { code: 'STORAGE_FULL', message: 'The photo could not be stored. Try again later.' }
		});
		expect(JSON.stringify(body)).not.toContain('XMinioStorageFull');
		const requestId = response.headers.get('x-request-id');
		const line = api.logs.find(
			(entry) => entry.level === 'warn' && entry.text.includes(`id=${requestId}`)
		);
		expect(line?.text).toContain(
			`STORAGE_FULL on GET /api/v1/probe/full id=${requestId}: XMinioStorageFull`
		);
		expect(line?.text).not.toContain('839201');
	});

	it('answers an unknown path with NOT_FOUND', async () => {
		const { response, body } = await get('/no/such/route');

		expect(response.status).toBe(404);
		expect(body).toMatchObject({
			error: { code: 'NOT_FOUND', message: 'This page or item does not exist.' }
		});
	});

	it('answers a body that is not JSON with VALIDATION', async () => {
		const response = await fetch(`${api.origin}/api/v1/probe/echo`, {
			method: 'POST',
			headers: { 'content-type': 'application/json', origin: APP_ORIGIN },
			body: '{"title": '
		});

		expect(response.status).toBe(400);
		expect(await response.json()).toMatchObject({
			error: { code: 'VALIDATION', message: 'The request body is not valid JSON.' }
		});
	});

	it('answers a body over the size limit with VALIDATION', async () => {
		const response = await fetch(`${api.origin}/api/v1/probe/echo`, {
			method: 'POST',
			headers: { 'content-type': 'application/json', origin: APP_ORIGIN },
			body: JSON.stringify({ text: 'x'.repeat(200_000) })
		});

		expect(response.status).toBe(400);
		expect(await response.json()).toMatchObject({
			error: { code: 'VALIDATION', message: 'The request is too large.' }
		});
	});

	it('maps a unique-index race to CONFLICT and a vanished row to NOT_FOUND', async () => {
		const duplicate = await get('/probe/duplicate');
		const gone = await get('/probe/gone');

		expect(duplicate.response.status).toBe(409);
		expect(duplicate.body).toMatchObject({
			error: { code: 'CONFLICT', message: 'This changed in the meantime. Reload and try again.' }
		});
		expect(gone.response.status).toBe(404);
		expect(gone.body).toMatchObject({ error: { code: 'NOT_FOUND' } });
	});
});
