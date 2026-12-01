/**
 * The conversation routes through the real HTTP pipeline (origin check, `AuthGuard`, the contract
 * interceptor, the exception filter) with the services over the in-memory repositories of
 * `support/conversations.ts`. Only reads reach a service: writes open a database transaction,
 * which in the test app would go to a PostgreSQL that is not there, so for writes only what is
 * decided before the service runs (session, validation) is checked here.
 */
import { randomUUID } from 'node:crypto';
import { APP_GUARD } from '@nestjs/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AuthGuard } from '../../src/modules/auth/auth.guard.js';
import { ConversationsController } from '../../src/modules/conversations/conversations.controller.js';
import type { UserRecord } from '../../src/modules/users/user.repository.js';
import {
	conversationFakes,
	conversationProviders,
	type ConversationFakes
} from './support/conversations.js';
import { startTestApp, type TestApp } from './support/http-app.js';
import { caller, cookieFor, error } from './support/http-client.js';

const fakes: ConversationFakes = conversationFakes();
let api: TestApp;
const call = caller(() => api);
let owner: UserRecord;
let kim: UserRecord;
let lee: UserRecord;
let conversationId: string;

beforeAll(async () => {
	api = await startTestApp({
		controllers: [ConversationsController],
		providers: [...conversationProviders(fakes), { provide: APP_GUARD, useClass: AuthGuard }]
	});
	owner = fakes.users.add({ email: 'owner@kaist.ac.kr', displayName: 'Park Owner' });
	kim = fakes.users.add({ email: 'kim@kaist.ac.kr', displayName: 'Kim Student' });
	lee = fakes.users.add({ email: 'lee@kaist.ac.kr' });
	const listing = fakes.listings.add(owner.id);
	const now = new Date();
	conversationId = (
		await fakes.conversations.create({
			subject: { listingId: listing.id },
			ownerId: owner.id,
			counterpartId: kim.id,
			openedBy: kim.id,
			now
		})
	).id;
	const seq = await fakes.conversations.allocateSeq(conversationId, now);
	await fakes.messages.create({
		conversationId,
		seq,
		senderId: kim.id,
		body: 'Hello',
		createdAt: now
	});
});

afterAll(async () => {
	await api.close();
});

async function answer(...args: Parameters<typeof call>) {
	const { status, body } = await call(...args);
	return { status, body };
}

describe('FR-AUTH-07: the conversation routes refuse a caller without a session', () => {
	it('answers UNAUTHENTICATED on each of them and stores nothing', async () => {
		const before = fakes.messages.rows.length;
		for (const [method, path, json] of [
			['GET', '/conversations'],
			['POST', '/conversations', { listingId: randomUUID() }],
			['GET', `/conversations/${conversationId}`],
			['PUT', `/conversations/${conversationId}/read`],
			['POST', `/conversations/${conversationId}/messages`, { body: 'Hi' }],
			['POST', `/requests/${randomUUID()}/responses`, { message: 'Hi' }]
		] as const) {
			const response = await call(path, { method, ...(json ? { json } : {}) });
			expect(response.status, `${method} ${path}`).toBe(401);
			expect(response.body).toMatchObject({ error: { code: 'UNAUTHENTICATED' } });
		}
		expect(fakes.messages.rows).toHaveLength(before);
	});
});

describe('FR-MSG-02: a message must have text and fit the limit before it is stored', () => {
	it('refuses an empty, blank or too long message with VALIDATION', async () => {
		const cookie = await cookieFor(kim);
		const before = fakes.messages.rows.length;
		for (const body of ['', '   ', 'x'.repeat(1001), undefined]) {
			const response = await answer(`/conversations/${conversationId}/messages`, {
				method: 'POST',
				cookie,
				json: body === undefined ? {} : { body }
			});
			expect(response.status, JSON.stringify(body)).toBe(400);
			expect(response.body).toMatchObject({ error: { code: 'VALIDATION' } });
		}
		expect(fakes.messages.rows).toHaveLength(before);
	});
});

describe('FR-REQ-04: a request response must carry a message', () => {
	it('answers the summary and the field message for an empty response', async () => {
		expect(
			await answer(`/requests/${randomUUID()}/responses`, {
				method: 'POST',
				cookie: await cookieFor(kim),
				json: { message: '' }
			})
		).toEqual({
			status: 400,
			body: error('VALIDATION', 'Write a short message to the requester.', {
				fieldErrors: { message: 'Write a message.' }
			})
		});
	});
});

describe('FR-MSG-01: opening a conversation needs a listing id', () => {
	it('refuses a missing, empty or non-text listing id with VALIDATION', async () => {
		const cookie = await cookieFor(lee);
		const before = fakes.conversations.rows.length;
		for (const json of [{}, { listingId: '' }, { listingId: 42 }])
			expect(
				await answer('/conversations', { method: 'POST', cookie, json }),
				JSON.stringify(json)
			).toEqual({
				status: 400,
				body: error('VALIDATION', 'Choose a listing.')
			});
		expect(fakes.conversations.rows).toHaveLength(before);
	});
});

describe('NFR-SEC-03: a conversation is read by its participants only', () => {
	it('gives a participant the conversation with its messages', async () => {
		const response = await answer(`/conversations/${conversationId}`, {
			cookie: await cookieFor(owner)
		});

		expect(response.status).toBe(200);
		expect(response.body).toMatchObject({
			data: {
				id: conversationId,
				owner: { id: owner.id, displayName: 'Park Owner' },
				counterpart: { id: kim.id, displayName: 'Kim Student' },
				messages: [{ senderId: kim.id, body: 'Hello' }],
				lock: null
			}
		});
	});

	it('answers NOT_FOUND to another student and for an unknown or malformed id', async () => {
		const cookie = await cookieFor(lee);
		for (const id of [conversationId, randomUUID(), 'not-an-id'])
			expect(await answer(`/conversations/${id}`, { cookie }), id).toEqual({
				status: 404,
				body: error('NOT_FOUND', expect.any(String))
			});
	});
});

describe('SDD 5.4.2: the conversation list answers the page envelope the web client follows', () => {
	it('lists the caller’s conversations with their unread counts', async () => {
		const response = await answer('/conversations?limit=10', { cookie: await cookieFor(owner) });

		expect(response.status).toBe(200);
		expect(response.body).toMatchObject({
			data: [{ id: conversationId, unreadCount: 1, lastMessage: { body: 'Hello' } }],
			page: { nextCursor: null }
		});
	});

	it('lists nothing for a student in no conversation, and refuses a bad page size', async () => {
		const cookie = await cookieFor(lee);
		expect(await answer('/conversations', { cookie })).toMatchObject({
			status: 200,
			body: { data: [] }
		});
		expect(await answer('/conversations?limit=500', { cookie })).toMatchObject({
			status: 400,
			body: { error: { code: 'VALIDATION' } }
		});
	});
});
