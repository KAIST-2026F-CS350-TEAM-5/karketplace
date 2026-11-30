/**
 * How many uploads the API holds at once, through the real HTTP pipeline (`AuthGuard`, the upload
 * interceptors, multer, the exception filter) with the services over the memory database and
 * object store. The transcoder waits at a gate the tests open, so uploads stay in flight; another
 * gate holds requests among the guards, before the route's interceptors run. `CountingSlots`
 * shows how many slots are taken, so a test waits for that instead of for timing.
 */
import { request, type ClientRequest } from 'node:http';
import type { CanActivate, ExecutionContext } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { SESSION_COOKIE } from '@karketplace/contracts';
import type { Request } from 'express';
import sharp from 'sharp';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuditLogService } from '../../src/common/audit/audit-log.service.js';
import { AuthGuard } from '../../src/modules/auth/auth.guard.js';
import { JoseSessionTokens } from '../../src/modules/auth/session-token.js';
import { ImageRepository } from '../../src/modules/images/image.repository.js';
import {
	ImageTranscoder,
	SharpImageTranscoder
} from '../../src/modules/images/image-transcoder.js';
import { ImagesController } from '../../src/modules/images/images.controller.js';
import { PrismaImageRepository } from '../../src/modules/images/prisma-image.repository.js';
import type { DecodeOutcome } from '../../src/modules/images/images.policy.js';
import { UploadSlots } from '../../src/modules/images/upload-slots.js';
import type { UserRecord } from '../../src/modules/users/user.repository.js';
import { startTestApp, testConfig, type TestApp } from './support/http-app.js';
import {
	listingFakes,
	listingProviders,
	memoryTransactionHost,
	type ListingFakes
} from './support/listings.js';

/** Open by default; while closed, `pass()` waits until it opens. */
class Gate {
	/** Calls waiting at the gate. */
	waiting = 0;
	private closed: Promise<void> | null = null;
	private release = () => {};

	close(): void {
		this.closed = new Promise((resolve) => (this.release = resolve));
	}

	open(): void {
		this.release();
		this.closed = null;
	}

	async pass(): Promise<void> {
		if (!this.closed) return;
		this.waiting += 1;
		try {
			await this.closed;
		} finally {
			this.waiting -= 1;
		}
	}
}

/** sharp's transcoder, except that `probe` waits at a gate. */
class GatedTranscoder extends SharpImageTranscoder {
	readonly gate = new Gate();

	override async probe(input: Buffer): Promise<DecodeOutcome> {
		await this.gate.pass();
		return super.probe(input);
	}
}

/** A global guard that holds requests at a gate, and keeps every request it sees. */
class GatedGuard implements CanActivate {
	readonly gate = new Gate();
	readonly seen: Request[] = [];

	async canActivate(context: ExecutionContext): Promise<boolean> {
		this.seen.push(context.switchToHttp().getRequest<Request>());
		await this.gate.pass();
		return true;
	}
}

/** The real slots, counted. */
class CountingSlots extends UploadSlots {
	/** Slots handed out so far. */
	granted = 0;
	/** Slots taken and not freed yet. */
	held = 0;

	override take(): (() => void) | null {
		const release = super.take();
		if (!release) return null;
		this.granted += 1;
		this.held += 1;
		let counted = true;
		return () => {
			if (counted) this.held -= 1;
			counted = false;
			release();
		};
	}
}

const fakes: ListingFakes = listingFakes();
const transcoder = new GatedTranscoder();
const guard = new GatedGuard();
const slots = new CountingSlots();
const tokens = new JoseSessionTokens(testConfig());
let api: TestApp;
let kim: UserRecord;
let park: UserRecord;
let photo: Buffer;

beforeAll(async () => {
	const host = memoryTransactionHost(fakes.database);
	api = await startTestApp({
		controllers: [ImagesController],
		providers: [
			...listingProviders(fakes),
			{ provide: ImageRepository, useValue: new PrismaImageRepository(host) },
			{ provide: ImageTranscoder, useValue: transcoder },
			{ provide: UploadSlots, useValue: slots },
			{ provide: AuditLogService, useValue: { hasEntry: async () => false } },
			{ provide: APP_GUARD, useClass: AuthGuard },
			{ provide: APP_GUARD, useValue: guard }
		]
	});
	kim = fakes.users.add({ email: 'kim@kaist.ac.kr' });
	park = fakes.users.add({ email: 'park@kaist.ac.kr' });
	fakes.restrictions.add(park.id, { scope: 'POST_CONTENT', reason: 'Spam' });
	photo = await sharp({ create: { width: 40, height: 30, channels: 3, background: '#2878c8' } })
		.png()
		.toBuffer();
});

afterAll(async () => {
	transcoder.gate.open();
	guard.gate.open();
	await api.close();
});

beforeEach(() => {
	fakes.storage.refuseWrites = false;
});

async function cookieFor(user: UserRecord): Promise<string> {
	const { token } = await tokens.issue(user.id, user.tokenVersion);
	return `${SESSION_COOKIE}=${token}`;
}

interface Answer {
	status: number;
	retryAfter: string | undefined;
	body: { data?: { id: string }; error?: { code: string; message: string; retryAfter?: number } };
}

interface Upload {
	answer: Promise<Answer>;
	/** Close the connection, as a browser tab that goes away does. */
	abort(): void;
}

const BOUNDARY = 'karketplace-test-boundary';

/**
 * `POST /uploads/images` with one file over a plain connection. With `complete: false` only the
 * first part of the body is sent and the request stays open.
 */
function upload(
	cookie: string,
	options: { bytes?: Buffer; field?: string; complete?: boolean } = {}
): Upload {
	const { bytes = photo, field = 'file', complete = true } = options;
	const head = Buffer.from(
		`--${BOUNDARY}\r\nContent-Disposition: form-data; name="${field}"; filename="lamp.png"\r\n` +
			'Content-Type: image/png\r\n\r\n'
	);
	const tail = Buffer.from(`\r\n--${BOUNDARY}--\r\n`);
	const url = new URL(`${api.origin}/api/v1/uploads/images`);
	let client: ClientRequest;
	const answer = new Promise<Answer>((resolve, reject) => {
		client = request(
			url,
			{
				method: 'POST',
				headers: {
					cookie,
					'content-type': `multipart/form-data; boundary=${BOUNDARY}`,
					'content-length': head.length + bytes.length + tail.length
				}
			},
			(response) => {
				const chunks: Buffer[] = [];
				response.on('data', (chunk: Buffer) => chunks.push(chunk));
				response.on('end', () =>
					resolve({
						status: response.statusCode ?? 0,
						retryAfter: response.headers['retry-after'],
						body: JSON.parse(Buffer.concat(chunks).toString('utf8')) as Answer['body']
					})
				);
			}
		);
		client.on('error', reject);
		client.write(head);
		if (complete) client.end(Buffer.concat([bytes, tail]));
		else client.write(bytes.subarray(0, 16));
	});
	answer.catch(() => {});
	return { answer, abort: () => client.destroy() };
}

const stored = () => ({
	objects: fakes.storage.objects.size,
	rows: fakes.database.listingImage.rows.length
});

const WAIT = { timeout: 5_000 };

/** Eight uploads waiting at the closed gate, which is how many the API takes at once. */
async function eightInFlight(cookie: string): Promise<Upload[]> {
	transcoder.gate.close();
	const uploads = Array.from({ length: 8 }, () => upload(cookie));
	await vi.waitFor(() => expect(transcoder.gate.waiting).toBe(8), WAIT);
	return uploads;
}

/** Every slot is free: eight uploads go through at once, and a ninth meanwhile does not. */
async function expectEverySlotFree(cookie: string): Promise<void> {
	await vi.waitFor(() => expect(slots.held).toBe(0), WAIT);
	const eight = await eightInFlight(cookie);
	expect((await upload(cookie).answer).status).toBe(429);
	transcoder.gate.open();
	for (const { answer } of eight) expect((await answer).status).toBe(201);
	await vi.waitFor(() => expect(slots.held).toBe(0), WAIT);
}

/** Until the server has seen the connections of `requests` close. */
const closedOnServer = (requests: readonly Request[]) =>
	vi.waitFor(() => expect(requests.every((req) => req.socket.destroyed)).toBe(true), WAIT);

describe(
	'NFR-QUAL-07: the API takes at most 8 uploads at once, so uploads cannot use up its memory',
	{
		timeout: 20_000
	},
	() => {
		it('refuses a ninth upload before reading it, with RATE_LIMITED and Retry-After', async () => {
			const cookie = await cookieFor(kim);
			const eight = await eightInFlight(cookie);
			const before = stored();

			// The ninth request's body never ends: the answer comes without reading it.
			const ninth = upload(cookie, { complete: false });
			const refused = await ninth.answer;
			ninth.abort();

			expect(refused).toMatchObject({
				status: 429,
				retryAfter: '5',
				body: {
					error: {
						code: 'RATE_LIMITED',
						message: 'Too many photos are being uploaded right now. Try again in 5 seconds.',
						retryAfter: 5
					}
				}
			});
			expect(stored()).toEqual(before);

			transcoder.gate.open();
			for (const { answer } of eight) expect((await answer).status).toBe(201);
			await vi.waitFor(() => expect(slots.held).toBe(0), WAIT);
			expect((await upload(cookie).answer).status).toBe(201);
		});

		it('frees the slot of every upload that is refused or fails', async () => {
			const cookie = await cookieFor(kim);
			const failures = [
				upload(cookie, { field: 'photo' }),
				upload(cookie, { bytes: Buffer.from('lecture notes') }),
				upload(cookie, { bytes: Buffer.alloc(10 * 1024 * 1024 + 1) }),
				upload(await cookieFor(park))
			];
			expect((await Promise.all(failures.map((f) => f.answer))).map((a) => a.status)).toEqual([
				400, 400, 400, 403
			]);
			fakes.storage.refuseWrites = true;
			const full = Array.from({ length: 4 }, () => upload(cookie));
			for (const { answer } of full) expect((await answer).status).toBe(507);
			fakes.storage.refuseWrites = false;

			await expectEverySlotFree(cookie);
		});

		it('frees the slot of an upload whose connection closes while its body is still coming', async () => {
			const cookie = await cookieFor(kim);
			const granted = slots.granted;
			const unfinished = Array.from({ length: 8 }, () => upload(cookie, { complete: false }));
			await vi.waitFor(() => expect(slots.granted).toBe(granted + 8), WAIT);
			// Until they go away, the unfinished uploads hold every slot.
			expect((await upload(cookie).answer).status).toBe(429);

			for (const { abort } of unfinished) abort();

			await expectEverySlotFree(cookie);
		});

		it('frees the slot of an upload whose connection closed before the route was reached', async () => {
			const cookie = await cookieFor(kim);
			guard.seen.length = 0;
			guard.gate.close();
			const gone = Array.from({ length: 8 }, () => upload(cookie, { complete: false }));
			await vi.waitFor(() => expect(guard.gate.waiting).toBe(8), WAIT);

			for (const { abort } of gone) abort();
			await vi.waitFor(() => expect(guard.seen.every((req) => req.destroyed)).toBe(true), WAIT);
			const granted = slots.granted;
			guard.gate.open();
			await vi.waitFor(() => expect(slots.granted).toBe(granted + 8), WAIT);

			await expectEverySlotFree(cookie);
		});

		it('keeps the slot of an upload whose client left until its photo is processed', async () => {
			const cookie = await cookieFor(kim);
			guard.seen.length = 0;
			const left = await eightInFlight(cookie);

			for (const { abort } of left) abort();
			await closedOnServer(guard.seen);
			// Their photos are still being decoded, so their memory is still in use.
			expect(slots.held).toBe(8);
			expect((await upload(cookie).answer).status).toBe(429);

			transcoder.gate.open();
			await expectEverySlotFree(cookie);
		});
	}
);
