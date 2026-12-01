import assert from 'node:assert/strict';
import test from 'node:test';
import * as v from 'valibot';
import {
	MAX_PRICE_KRW,
	REQUESTS_PATH,
	RequestListQuerySchema,
	RequestSchema,
	buildPath,
	isCalendarDate,
	requestPath,
	routes,
	toFieldErrors,
	utcDateOf,
	utcMidnightOf,
	validationErrorBody,
	type RequestCommand,
	type RequestInput,
	type RequestSearch,
	type RouteSpec
} from '../src/index.ts';

/** What the web request form sends with every field filled in. */
const filled: RequestInput = {
	title: 'Physics textbook',
	description: 'Used physics textbook for class.',
	category: 'BOOKS',
	maxPrice: 15_000,
	desiredCondition: 'USED',
	deadline: '2098-11-21'
};

const requestErrors = (input: unknown) =>
	toFieldErrors(v.safeParse(RequestSchema, input).issues ?? []);

const boardIssue = (query: Record<string, unknown>) =>
	v.safeParse(RequestListQuerySchema, query).issues?.[0]?.message;

/* ---------- request body ---------- */

test('FR-REQ-02: a request body is taken as the form sends it, trimmed', () => {
	assert.deepEqual(
		v.parse(RequestSchema, {
			...filled,
			title: '  Physics textbook ',
			description: ' Used physics textbook for class. ',
			requesterId: 'someone-else',
			status: 'FULFILLED'
		}),
		filled
	);
});

test('FR-REQ-02: only the description is required; a blank title is no title', () => {
	const empty = {
		title: null,
		category: null,
		maxPrice: null,
		desiredCondition: null,
		deadline: null
	};
	assert.deepEqual(v.parse(RequestSchema, { description: 'A spare charger.' }), {
		...empty,
		description: 'A spare charger.'
	});
	assert.deepEqual(
		v.parse(RequestSchema, { ...empty, title: '   ', description: 'A spare charger.' }),
		{ ...empty, description: 'A spare charger.' }
	);
});

test('FR-REQ-02: a request without a description answers the field’s own message', () => {
	assert.deepEqual(requestErrors({}), { description: 'Describe what you are looking for.' });
	assert.deepEqual(requestErrors({ ...filled, description: '  ' }), {
		description: 'Describe what you are looking for.'
	});
	assert.deepEqual(requestErrors({ ...filled, description: 42 }), {
		description: 'Describe what you are looking for.'
	});
});

test('NFR-QUAL-03: a field of the wrong type answers that field’s own message', () => {
	const wrongTypes = {
		title: 5,
		description: ['Used physics textbook'],
		category: 7,
		maxPrice: '15000',
		desiredCondition: true,
		deadline: 20981121
	};
	assert.deepEqual(requestErrors(wrongTypes), {
		title: 'Enter the title as text.',
		description: 'Describe what you are looking for.',
		category: 'Choose a valid category.',
		maxPrice: 'Enter a whole-won budget from ₩0 to ₩10,000,000.',
		desiredCondition: 'Choose a valid condition.',
		deadline: 'Choose a valid date.'
	});
});

test('FR-REQ-02: a title has at most 80 characters and a description at most 1000', () => {
	assert.equal(v.safeParse(RequestSchema, { ...filled, title: 't'.repeat(80) }).success, true);
	assert.deepEqual(requestErrors({ ...filled, title: 't'.repeat(81) }), {
		title: 'Keep the title under 80 characters.'
	});
	assert.equal(
		v.safeParse(RequestSchema, { ...filled, description: 'd'.repeat(1000) }).success,
		true
	);
	assert.deepEqual(requestErrors({ ...filled, description: 'd'.repeat(1001) }), {
		description: 'Keep the description under 1000 characters.'
	});
});

test('FR-REQ-02: a title or description PostgreSQL could not store is refused', () => {
	assert.deepEqual(requestErrors({ ...filled, title: 'Lamp\u0000', description: 'a\u0000b' }), {
		title: 'This text contains a character that cannot be saved.',
		description: 'This text contains a character that cannot be saved.'
	});
});

test('FR-REQ-02: a maximum price is a whole-won budget from 0 to 10,000,000', () => {
	assert.equal(v.parse(RequestSchema, { ...filled, maxPrice: 0 }).maxPrice, 0);
	assert.equal(
		v.parse(RequestSchema, { ...filled, maxPrice: MAX_PRICE_KRW }).maxPrice,
		MAX_PRICE_KRW
	);
	// The web form's own wording (`readRequestFields` in apps/web).
	for (const maxPrice of [-1, 1.5, MAX_PRICE_KRW + 1, '15000', Number.NaN])
		assert.deepEqual(
			requestErrors({ ...filled, maxPrice }),
			{ maxPrice: 'Enter a whole-won budget from ₩0 to ₩10,000,000.' },
			String(maxPrice)
		);
});

const PAST = 'Choose today or a future date in Korea time.';
const deadlineError = (deadline: unknown) => requestErrors({ ...filled, deadline }).deadline;

test('FR-REQ-02: a deadline is today or later in Korea, judged when the request arrives', (t) => {
	// 23:59:59.999 on 20 November in Korea.
	t.mock.timers.enable({ apis: ['Date'], now: new Date('2026-11-20T14:59:59.999Z') });
	assert.equal(deadlineError('2026-11-20'), undefined);
	assert.equal(deadlineError('2026-11-19'), PAST);
	assert.equal(deadlineError('9999-12-31'), undefined);
	// One millisecond later it is 21 November in Korea (still the 20th in UTC).
	t.mock.timers.setTime(Date.parse('2026-11-20T15:00:00.000Z'));
	assert.equal(deadlineError('2026-11-20'), PAST);
	assert.equal(deadlineError('2026-11-21'), undefined);
});

test('FR-REQ-02: a deadline is a calendar date written yyyy-mm-dd', () => {
	assert.equal(
		v.parse(RequestSchema, { ...filled, deadline: '2096-02-29' }).deadline,
		'2096-02-29'
	);
	for (const deadline of ['2098-02-29', '2098-02-30', '2098-04-31', '2098-13-01', '2098-1-5'])
		assert.equal(deadlineError(deadline), 'Choose a valid date.', deadline);
	for (const deadline of ['21/11/2098', '2098-11-21T00:00:00Z', '', 20981121])
		assert.equal(deadlineError(deadline), 'Choose a valid date.', String(deadline));
});

test('FR-REQ-02: a deadline travels as its calendar day in any time zone', () => {
	// A SQL `DATE` comes in a `Date` at midnight UTC of its day.
	assert.equal(utcMidnightOf('2026-11-20').toISOString(), '2026-11-20T00:00:00.000Z');
	assert.equal(utcDateOf(new Date('2026-11-20T00:00:00.000Z')), '2026-11-20');
	// The day in UTC, not in Korea, where 15:00 UTC is already 21 November.
	assert.equal(utcDateOf(new Date('2026-11-20T15:00:00.000Z')), '2026-11-20');
	assert.equal(isCalendarDate('2096-02-29'), true);
	for (const value of ['2098-02-29', '2098-02-30', '2098-04-31', '2098-13-01', '2098-1-5', ''])
		assert.equal(isCalendarDate(value), false, value);
});

test('FR-REQ-02: category and desired condition come from the fixed lists', () => {
	assert.deepEqual(requestErrors({ ...filled, category: 'CARS', desiredCondition: 'BROKEN' }), {
		category: 'Choose a valid category.',
		desiredCondition: 'Choose a valid condition.'
	});
});

/* ---------- board query ---------- */

test('FR-REQ-03: the board without filters is the newest 20', () => {
	const query = v.parse(RequestListQuerySchema, {});
	assert.deepEqual(query, { limit: 20, sort: 'newest' });
});

test('FR-REQ-09: the query string the web client sends is read with its types', () => {
	// `http-gateway.svelte.ts` sends every defined `RequestSearch` value through `String()`.
	const search: Required<RequestSearch> = {
		q: ' physics book ',
		category: 'BOOKS',
		desiredCondition: 'USED',
		sort: 'budgetDesc',
		cursor: 'opaque'
	};
	const sent = Object.fromEntries(Object.entries(search).map(([k, value]) => [k, String(value)]));
	assert.deepEqual(v.parse(RequestListQuerySchema, { ...sent, limit: '5' }), {
		...search,
		limit: 5,
		q: 'physics book'
	});
	assert.equal(v.parse(RequestListQuerySchema, { sort: 'deadline' }).sort, 'deadline');
});

test('FR-REQ-09: a blank keyword is no keyword; a long one is refused', () => {
	assert.equal(v.parse(RequestListQuerySchema, { q: '   ' }).q, undefined);
	assert.equal(v.safeParse(RequestListQuerySchema, { q: 'k'.repeat(100) }).success, true);
	assert.equal(boardIssue({ q: 'k'.repeat(101) }), 'Keep the search under 100 characters.');
	assert.equal(
		boardIssue({ q: 'lamp\u0000' }),
		'The search words contain a character that cannot be searched.'
	);
});

test('FR-REQ-09: a filter, sort or page size outside its values is refused with its own message', () => {
	assert.equal(boardIssue({ category: 'CARS' }), 'Choose a valid category.');
	assert.equal(boardIssue({ desiredCondition: 'BROKEN' }), 'Choose a valid condition.');
	assert.equal(boardIssue({ sort: 'priceAsc' }), 'Choose a valid sort order.');
	for (const limit of ['0', '101', '2.5', 'ten'])
		assert.equal(boardIssue({ limit }), 'Use a page size from 1 to 100.', limit);
	assert.equal(boardIssue({ cursor: '' }), 'This page link is not valid.');
});

test('BR-09: the board cannot ask for closed requests or another requester', () => {
	const query = v.parse(RequestListQuerySchema, { status: 'FULFILLED', requesterId: 'someone' });
	assert.deepEqual(query, { limit: 20, sort: 'newest' });
});

/* ---------- validation answers ---------- */

test('NFR-QUAL-03: a request that cannot be posted answers a summary and field errors', () => {
	for (const route of [routes.createRequest, routes.updateRequest]) {
		const result = v.safeParse(route.body, { ...filled, description: '', maxPrice: -1 });
		assert.deepEqual(validationErrorBody(route, result.issues ?? []), {
			code: 'VALIDATION',
			message: 'Check the highlighted fields.',
			fieldErrors: {
				description: 'Describe what you are looking for.',
				maxPrice: 'Enter a whole-won budget from ₩0 to ₩10,000,000.'
			}
		});
	}
});

test('NFR-QUAL-03: a bad board query answers its first problem without field errors', () => {
	const result = v.safeParse(routes.listRequests.query, { sort: 'oldest', limit: '0' });
	assert.deepEqual(validationErrorBody(routes.listRequests, result.issues ?? []), {
		code: 'VALIDATION',
		message: 'Use a page size from 1 to 100.'
	});
});

/* ---------- the routes the web client calls ---------- */

test('SDD 5.4.2: the request routes are at the paths the web client builds', () => {
	const id = 'a b/c';
	assert.equal(routes.listRequests.path, REQUESTS_PATH);
	assert.equal(routes.createRequest.path, REQUESTS_PATH);
	assert.equal(buildPath(routes.getRequest, { id }), requestPath(id));
	assert.equal(buildPath(routes.updateRequest, { id }), requestPath(id));
	assert.deepEqual(
		[
			routes.listRequests.method,
			routes.getRequest.method,
			routes.createRequest.method,
			routes.updateRequest.method
		],
		['GET', 'GET', 'POST', 'PATCH']
	);
	assert.equal(routes.listRequests.response, 'page');
	assert.equal(routes.createRequest.status, 201);
});

test('FR-REQ-05 and BR-03: each command of the web client’s changeRequest is a route', () => {
	// `changeRequest(id, command)`: DELETE on the request to remove it, else POST `<request>/<command>`.
	const id = 'a b/c';
	const commands: Record<RequestCommand, RouteSpec> = {
		fulfill: routes.fulfillRequest,
		cancel: routes.cancelRequest,
		remove: routes.removeRequest
	};
	for (const [command, route] of Object.entries(commands)) {
		const sent =
			command === 'remove'
				? { method: 'DELETE', path: requestPath(id) }
				: { method: 'POST', path: `${requestPath(id)}/${command}` };
		assert.deepEqual({ method: route.method, path: buildPath(route, { id }) }, sent, command);
		assert.deepEqual([route.status, route.response, route.body], [200, 'data', undefined]);
	}
});

test('FR-AUTH-07: every request route needs a signed-in student', () => {
	const names = Object.keys(routes).filter((name) => /Requests?$/.test(name));
	assert.deepEqual(names, [
		'listRequests',
		'getRequest',
		'createRequest',
		'updateRequest',
		'fulfillRequest',
		'cancelRequest',
		'removeRequest',
		'respondToRequest'
	]);
	for (const name of names) assert.equal(routes[name as keyof typeof routes].auth, 'user', name);
});
