/**
 * The item request use cases (`RequestsService`, `RequestStateService`) with their Prisma adapter
 * over the memory database: what is stored, what is answered, which events and audit entries
 * follow.
 */
import { randomUUID } from 'node:crypto';
import { serviceToday, utcMidnightOf, type RequestBody } from '@karketplace/contracts';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Principal } from '../../src/common/auth/auth.decorators.js';
import { RequestStateService } from '../../src/modules/requests/request-state.service.js';
import { RequestsService } from '../../src/modules/requests/requests.service.js';
import { failure, principalOf } from './support/memory-app.js';
import {
	dayFromToday,
	startRequests,
	type ItemRequestRow,
	type Requests
} from './support/requests.js';

let app: Requests;
let requests: RequestsService;
let state: RequestStateService;
let kim: Principal;
let lee: Principal;
let admin: Principal;

beforeAll(async () => {
	app = await startRequests();
	requests = app.get(RequestsService);
	state = app.get(RequestStateService);
	kim = principalOf(app.users.add({ email: 'kim@kaist.ac.kr', displayName: 'Kim Requester' }));
	lee = principalOf(app.users.add({ email: 'lee@kaist.ac.kr', displayName: 'Lee Student' }));
	admin = principalOf(app.users.add({ email: 'admin@kaist.ac.kr', role: 'ADMIN' }));
});

afterAll(async () => {
	await app.close();
});

beforeEach(() => {
	app.events.length = 0;
});

/** What `RequestSchema` hands the handler for a filled-in form. */
function body(fields: Partial<RequestBody> = {}): RequestBody {
	return {
		title: 'Physics textbook',
		description: 'Used physics textbook for class.',
		category: 'BOOKS',
		maxPrice: 15_000,
		desiredCondition: 'USED',
		deadline: '2098-11-21',
		...fields
	};
}

const row = (id: string) => app.database.itemRequest.find({ id });

describe('FR-REQ-01: a signed-in student posts an item request', () => {
	it('stores it as active and answers the view the web client reads', async () => {
		const request = await requests.create(kim, body());

		expect(request).toEqual({
			id: expect.any(String),
			requester: { id: kim.id, displayName: 'Kim Requester' },
			title: 'Physics textbook',
			description: 'Used physics textbook for class.',
			category: 'BOOKS',
			maxPrice: 15_000,
			desiredCondition: 'USED',
			deadline: '2098-11-21',
			status: 'ACTIVE',
			closeReason: null,
			createdAt: expect.stringMatching(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/),
			updatedAt: expect.stringMatching(/Z$/)
		});
		expect(row(request.id)).toMatchObject({
			requesterId: kim.id,
			status: 'ACTIVE',
			closeReason: null,
			closedAt: null,
			deadline: new Date('2098-11-21T00:00:00.000Z')
		});
	});

	it('announces the new request after it is stored', async () => {
		const request = await requests.create(kim, body());

		expect(app.events.map((e) => [e.name, e.payload])).toEqual([
			['request.changed', { requestId: request.id, requesterId: kim.id }]
		]);
	});
});

/** A request row straight in the table, as another session or an earlier day left it. */
function stored(fields: Partial<ItemRequestRow> = {}): ItemRequestRow {
	return app.database.itemRequest.insert({
		requesterId: kim.id,
		title: 'Desk lamp wanted',
		description: 'Any lamp for a small desk.',
		...fields
	});
}

/** Yesterday's date in Korea, as the `DATE` column holds it. */
const yesterday = () => utcMidnightOf(dayFromToday(-1));

describe('FR-REQ-04: a student may reply to another student’s active request', () => {
	it('allows an active request and keeps its state and events unchanged', async () => {
		const request = stored();
		expect(await state.lockForResponse(request.id, lee)).toMatchObject({
			id: request.id,
			status: 'ACTIVE'
		});
		expect(row(request.id)?.status).toBe('ACTIVE');
		expect(app.events).toEqual([]);
	});

	it('refuses the requester, an expired request, and a hidden request', async () => {
		const active = stored();
		const expired = stored({ deadline: yesterday() });
		const removed = stored({ status: 'REMOVED', closeReason: 'REMOVED' });
		expect(await failure(state.lockForResponse(active.id, kim))).toMatchObject({
			code: 'FORBIDDEN'
		});
		expect(await failure(state.lockForResponse(expired.id, lee))).toMatchObject({
			code: 'CONFLICT'
		});
		expect(await failure(state.lockForResponse(removed.id, lee))).toMatchObject({
			code: 'NOT_FOUND'
		});
	});
});

describe('SDD 5.4.2: a student opens a request by its id', () => {
	it('reads any request that is not removed, whoever posted it', async () => {
		const fulfilled = stored({ status: 'FULFILLED', closeReason: 'FULFILLED_BY_OWNER' });

		expect(await requests.get(lee, fulfilled.id)).toMatchObject({
			id: fulfilled.id,
			requester: { id: kim.id, displayName: 'Kim Requester' },
			status: 'FULFILLED',
			closeReason: 'FULFILLED_BY_OWNER'
		});
	});

	it('answers NOT_FOUND for an id that names no request', async () => {
		expect(await failure(requests.get(lee, randomUUID()))).toEqual({
			code: 'NOT_FOUND',
			message: 'This request does not exist.'
		});
	});
});

describe('SDD 5.4.1: a removed request is shown only to its requester and administrators', () => {
	it('hides it from other students and shows it to the requester and an administrator', async () => {
		const removed = stored({ status: 'REMOVED', closeReason: 'REMOVED' });

		expect(await failure(requests.get(lee, removed.id))).toEqual({
			code: 'NOT_FOUND',
			message: 'This request was removed and is no longer available.'
		});
		expect(await requests.get(kim, removed.id)).toMatchObject({ status: 'REMOVED' });
		expect(await requests.get(admin, removed.id)).toMatchObject({ status: 'REMOVED' });
	});
});

describe('FR-REQ-08: a request past its deadline day reads as expired before anything writes it', () => {
	it('shows a stored ACTIVE request whose deadline was yesterday as CANCELED / EXPIRED', async () => {
		const overdue = stored({ deadline: yesterday() });

		expect(await requests.get(lee, overdue.id)).toMatchObject({
			status: 'CANCELED',
			closeReason: 'EXPIRED',
			deadline: dayFromToday(-1)
		});
		expect(row(overdue.id)).toMatchObject({ status: 'ACTIVE', closeReason: null });
	});

	it('keeps a request whose deadline is today active', async () => {
		const today = stored({ deadline: utcMidnightOf(serviceToday()) });

		expect(await requests.get(lee, today.id)).toMatchObject({ status: 'ACTIVE' });
	});
});

describe('BR-03: the requester edits an active request', () => {
	it('replaces every field and keeps it active', async () => {
		const request = await requests.create(kim, body());
		app.events.length = 0;

		const edited = await requests.update(
			kim,
			request.id,
			body({
				title: null,
				description: 'Any physics book.',
				category: null,
				maxPrice: null,
				desiredCondition: null,
				deadline: null
			})
		);

		expect(edited).toMatchObject({
			id: request.id,
			title: null,
			description: 'Any physics book.',
			category: null,
			maxPrice: null,
			desiredCondition: null,
			deadline: null,
			status: 'ACTIVE',
			closeReason: null
		});
		expect(row(request.id)).toMatchObject({ description: 'Any physics book.', deadline: null });
		expect(app.events.map((e) => [e.name, e.payload])).toEqual([
			['request.changed', { requestId: request.id, requesterId: kim.id }]
		]);
	});

	it('refuses to edit a closed request, naming its state', async () => {
		for (const [status, closeReason, word] of [
			['FULFILLED', 'FULFILLED_BY_OWNER', 'fulfilled'],
			['CANCELED', 'CANCELED_BY_OWNER', 'canceled'],
			['REMOVED', 'REMOVED', 'removed']
		] as const) {
			const closed = stored({ status, closeReason });
			expect(await failure(requests.update(kim, closed.id, body()))).toEqual({
				code: 'CONFLICT',
				message: `This request is already ${word}.`
			});
			expect(row(closed.id)).toMatchObject({ description: 'Any lamp for a small desk.' });
		}
	});

	it('refuses to edit a request whose deadline has passed, saying it has expired', async () => {
		const overdue = stored({ deadline: yesterday() });

		expect(await failure(requests.update(kim, overdue.id, body()))).toEqual({
			code: 'CONFLICT',
			message: 'This request has expired.'
		});
	});
});

describe('FR-REQ-05: the requester marks a request fulfilled or canceled', () => {
	it('fulfils an active request and announces the change', async () => {
		const request = stored();
		app.events.length = 0;

		expect(await requests.fulfill(kim, request.id)).toMatchObject({
			status: 'FULFILLED',
			closeReason: 'FULFILLED_BY_OWNER'
		});
		expect(row(request.id)).toMatchObject({
			status: 'FULFILLED',
			closeReason: 'FULFILLED_BY_OWNER',
			closedAt: expect.any(Date)
		});
		const ids = { requestId: request.id, requesterId: kim.id };
		expect(app.events.map((e) => [e.name, e.payload])).toEqual([
			['request.changed', ids],
			['request.statusChanged', { ...ids, from: 'ACTIVE', to: 'FULFILLED', actorId: kim.id }]
		]);
	});

	it('cancels an active request', async () => {
		const request = stored();

		expect(await requests.cancel(kim, request.id)).toMatchObject({
			status: 'CANCELED',
			closeReason: 'CANCELED_BY_OWNER'
		});
		expect(row(request.id)).toMatchObject({ status: 'CANCELED', closeReason: 'CANCELED_BY_OWNER' });
	});
});

describe('BR-09: a closed request cannot be fulfilled or canceled again', () => {
	it('refuses with the state it is in and changes nothing', async () => {
		const fulfilled = stored({ status: 'FULFILLED', closeReason: 'FULFILLED_BY_OWNER' });
		app.events.length = 0;

		expect(await failure(requests.cancel(kim, fulfilled.id))).toEqual({
			code: 'CONFLICT',
			message: 'This request is already fulfilled.'
		});
		expect(await failure(requests.fulfill(kim, fulfilled.id))).toEqual({
			code: 'CONFLICT',
			message: 'This request is already fulfilled.'
		});
		expect(row(fulfilled.id)).toMatchObject({ status: 'FULFILLED' });
		expect(app.events).toEqual([]);
	});

	it('says that a request past its deadline has expired, whether or not expiry wrote it', async () => {
		const overdue = stored({ deadline: yesterday() });
		const written = stored({ deadline: yesterday(), status: 'CANCELED', closeReason: 'EXPIRED' });

		for (const request of [overdue, written]) {
			for (const change of [
				() => requests.fulfill(kim, request.id),
				() => requests.cancel(kim, request.id),
				() => requests.update(kim, request.id, body())
			])
				expect(await failure(change())).toEqual({
					code: 'CONFLICT',
					message: 'This request has expired.'
				});
			expect(row(request.id)).toEqual(request);
		}
	});
});

describe('BR-03: the requester removes a request', () => {
	it('removes it from any status but removed, audits it and announces it', async () => {
		for (const status of ['ACTIVE', 'FULFILLED', 'CANCELED'] as const) {
			const request = stored({ status });
			app.events.length = 0;

			expect(await requests.remove(kim, request.id)).toMatchObject({
				status: 'REMOVED',
				closeReason: 'REMOVED'
			});
			expect(row(request.id)).toMatchObject({ status: 'REMOVED', closeReason: 'REMOVED' });
			expect(app.database.auditLog.find({ targetId: request.id })).toMatchObject({
				action: 'request.removed',
				actorId: kim.id,
				targetType: 'ItemRequest'
			});
			expect(app.events.map((e) => e.name)).toEqual(['request.changed', 'request.statusChanged']);
			expect(app.events[1]?.payload).toMatchObject({ from: status, to: 'REMOVED' });
		}
	});

	it('removes a request past its deadline, which was canceled', async () => {
		const overdue = stored({ deadline: yesterday() });
		app.events.length = 0;

		expect(await requests.remove(kim, overdue.id)).toMatchObject({ status: 'REMOVED' });
		expect(app.events[1]?.payload).toMatchObject({ from: 'CANCELED', to: 'REMOVED' });
	});

	it('refuses a second removal', async () => {
		const removed = stored({ status: 'REMOVED', closeReason: 'REMOVED' });

		expect(await failure(requests.remove(kim, removed.id))).toEqual({
			code: 'CONFLICT',
			message: 'This request is already removed.'
		});
		expect(app.database.auditLog.find({ targetId: removed.id })).toBeUndefined();
	});
});

describe('BR-10: a restricted account cannot post or edit requests, but can still close and remove its own', () => {
	it('refuses a POST_CONTENT or ALL restriction with its wording and stores nothing', async () => {
		for (const scope of ['POST_CONTENT', 'ALL'] as const) {
			const user = principalOf(app.users.add({ email: `${scope}@kaist.ac.kr` }));
			app.restrictions.add(user.id, { scope, reason: 'Spam' });
			const before = app.database.itemRequest.rows.length;

			expect(await failure(requests.create(user, body()))).toEqual({
				code: 'RESTRICTED',
				message: expect.stringMatching(
					/^Your account is restricted from (posting listings and requests|all student actions)\. Reason: Spam$/
				)
			});
			expect(app.database.itemRequest.rows.length).toBe(before);
		}
	});

	it('lets an account restricted only from messaging post', async () => {
		const user = principalOf(app.users.add({ email: 'quiet@kaist.ac.kr' }));
		app.restrictions.add(user.id, { scope: 'COMMUNICATE' });

		expect(await requests.create(user, body())).toMatchObject({ status: 'ACTIVE' });
	});

	it('refuses an edit by a requester restricted from posting, after the state check', async () => {
		const user = principalOf(app.users.add({ email: 'edit-restricted@kaist.ac.kr' }));
		const request = stored({ requesterId: user.id, title: 'Physics textbook' });
		app.restrictions.add(user.id, { scope: 'POST_CONTENT', reason: 'Spam' });

		expect(await failure(requests.update(user, request.id, body({ title: 'New' })))).toMatchObject({
			code: 'RESTRICTED'
		});
		expect(row(request.id)).toMatchObject({ title: 'Physics textbook' });
		const fulfilled = stored({ requesterId: user.id, status: 'FULFILLED' });
		expect(await failure(requests.update(user, fulfilled.id, body()))).toMatchObject({
			code: 'CONFLICT'
		});
	});

	it('lets a requester under any restriction, ALL included, still fulfil or cancel', async () => {
		const user = principalOf(app.users.add({ email: 'close-restricted@kaist.ac.kr' }));
		app.restrictions.add(user.id, { scope: 'ALL', reason: 'Spam' });

		expect(await requests.fulfill(user, stored({ requesterId: user.id }).id)).toMatchObject({
			status: 'FULFILLED'
		});
		expect(await requests.cancel(user, stored({ requesterId: user.id }).id)).toMatchObject({
			status: 'CANCELED'
		});
	});

	it('lets a requester under any restriction, ALL included, still take a request down', async () => {
		const user = principalOf(app.users.add({ email: 'remove-restricted@kaist.ac.kr' }));
		app.restrictions.add(user.id, { scope: 'ALL', reason: 'Spam' });

		expect(await requests.remove(user, stored({ requesterId: user.id }).id)).toMatchObject({
			status: 'REMOVED'
		});
	});
});

describe('FR-REQ-07: no student changes or closes the request of another (BR-03)', () => {
	it('refuses every requester action with its own message and changes nothing', async () => {
		const request = stored();
		app.events.length = 0;

		expect(await failure(requests.update(lee, request.id, body()))).toEqual({
			code: 'FORBIDDEN',
			message: 'Only the requester can edit this request.'
		});
		expect(await failure(requests.fulfill(lee, request.id))).toEqual({
			code: 'FORBIDDEN',
			message: 'Only the requester can close this request.'
		});
		expect(await failure(requests.cancel(lee, request.id))).toEqual({
			code: 'FORBIDDEN',
			message: 'Only the requester can cancel this request.'
		});
		expect(await failure(requests.remove(lee, request.id))).toEqual({
			code: 'FORBIDDEN',
			message: 'Only the requester can delete this request.'
		});
		expect(row(request.id)).toEqual(request);
		expect(app.events).toEqual([]);
	});

	it('refuses an administrator the requester routes too', async () => {
		const request = stored();

		expect(await failure(requests.remove(admin, request.id))).toEqual({
			code: 'FORBIDDEN',
			message: 'Only the requester can delete this request.'
		});
		expect(await failure(requests.update(admin, request.id, body()))).toMatchObject({
			code: 'FORBIDDEN'
		});
	});

	it('answers NOT_FOUND for another student’s removed request, as reading it does', async () => {
		const removed = stored({ status: 'REMOVED', closeReason: 'REMOVED' });
		const notFound = {
			code: 'NOT_FOUND',
			message: 'This request was removed and is no longer available.'
		};

		expect(await failure(requests.update(lee, removed.id, body()))).toEqual(notFound);
		expect(await failure(requests.fulfill(lee, removed.id))).toEqual(notFound);
		expect(await failure(requests.cancel(lee, removed.id))).toEqual(notFound);
		expect(await failure(requests.remove(lee, removed.id))).toEqual(notFound);
	});

	it('answers NOT_FOUND to a change of an id that names no request', async () => {
		for (const change of [
			() => requests.update(kim, randomUUID(), body()),
			() => requests.fulfill(kim, randomUUID()),
			() => requests.cancel(kim, randomUUID()),
			() => requests.remove(kim, randomUUID())
		])
			expect(await failure(change())).toEqual({
				code: 'NOT_FOUND',
				message: 'This request does not exist.'
			});
	});
});

describe('BR-03: an administrator may take any request down, and only an administrator', () => {
	it('removes a request of any status but removed and audits it as an administrator’s', async () => {
		for (const status of ['ACTIVE', 'FULFILLED', 'CANCELED'] as const) {
			const request = stored({ status });
			app.events.length = 0;

			expect(await state.removeByAdmin(request.id, admin)).toMatchObject({
				status: 'REMOVED',
				closeReason: 'REMOVED'
			});
			expect(app.database.auditLog.find({ targetId: request.id })).toMatchObject({
				action: 'request.removedByAdmin',
				actorId: admin.id
			});
			expect(app.events[1]?.payload).toMatchObject({ to: 'REMOVED', actorId: admin.id });
		}
	});

	it('refuses a student, the requester included, and a second removal', async () => {
		const request = stored();
		for (const who of [kim, lee])
			expect(await failure(state.removeByAdmin(request.id, who))).toEqual({
				code: 'FORBIDDEN',
				message: 'Only administrators can use moderation tools.'
			});
		const removed = stored({ status: 'REMOVED', closeReason: 'REMOVED' });
		expect(await failure(state.removeByAdmin(removed.id, admin))).toEqual({
			code: 'CONFLICT',
			message: 'This request is already removed.'
		});
	});
});

describe('FR-REQ-08: expiring closes each request whose deadline day has ended, once', () => {
	// 00:00 on 21 November 2026 in Korea; the rows other tests left have later deadlines.
	const now = new Date('2026-11-20T15:00:00.000Z');

	it('cancels active requests due before today in Korea and leaves every other one', async () => {
		const due = stored({ deadline: utcMidnightOf('2026-11-20') });
		const longDue = stored({ deadline: utcMidnightOf('2026-10-01') });
		const today = stored({ deadline: utcMidnightOf('2026-11-21') });
		const fulfilled = stored({ deadline: utcMidnightOf('2026-11-19'), status: 'FULFILLED' });
		const open = stored({ deadline: null });
		app.events.length = 0;

		expect(await state.expireOverdue(now)).toBe(2);

		for (const request of [due, longDue])
			expect(row(request.id)).toMatchObject({
				status: 'CANCELED',
				closeReason: 'EXPIRED',
				closedAt: now
			});
		expect(row(today.id)).toMatchObject({ status: 'ACTIVE' });
		expect(row(fulfilled.id)).toMatchObject({ status: 'FULFILLED' });
		expect(row(open.id)).toMatchObject({ status: 'ACTIVE' });
		const ids = { requestId: due.id, requesterId: kim.id };
		const about = (id: string) =>
			app.events.filter((e) => 'requestId' in e.payload && e.payload.requestId === id);
		expect(about(due.id).map((e) => [e.name, e.payload])).toEqual([
			['request.expired', ids],
			['request.changed', ids],
			['request.statusChanged', { ...ids, from: 'ACTIVE', to: 'CANCELED', actorId: null }]
		]);
	});

	it('closes nothing the second time', async () => {
		stored({ deadline: utcMidnightOf('2026-11-19') });
		expect(await state.expireOverdue(now)).toBe(1);
		app.events.length = 0;

		expect(await state.expireOverdue(now)).toBe(0);
		expect(app.events).toEqual([]);
	});
});
