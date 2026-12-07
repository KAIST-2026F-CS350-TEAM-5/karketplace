import assert from 'node:assert/strict';
import test from 'node:test';
import * as v from 'valibot';
import {
	AUTH_PATHS,
	PageQuerySchema,
	buildPath,
	buildQueryString,
	routeUrl,
	routes,
	validationErrorBody,
	type RouteSpec
} from '../src/index.ts';

const getThing = {
	method: 'GET',
	path: '/things/:id/parts/:partId',
	auth: 'user',
	status: 200,
	response: 'data',
	errors: ['NOT_FOUND']
} as const satisfies RouteSpec;

test('a path template is filled with encoded parameters', () => {
	assert.equal(buildPath(getThing, { id: 'a b', partId: 'x/y' }), '/things/a%20b/parts/x%2Fy');
});

test('a missing or empty path parameter is refused', () => {
	assert.throws(() => buildPath(getThing, { id: '', partId: 'p' }), /Missing path parameter "id"/);
	assert.throws(
		() => buildPath(getThing, { id: 'a' } as { id: string; partId: string }),
		/Missing path parameter "partId"/
	);
});

test('a query string leaves out undefined, null and empty values', () => {
	assert.equal(buildQueryString(undefined), '');
	assert.equal(buildQueryString({ q: '', category: undefined, sort: null }), '');
	assert.equal(
		buildQueryString({ q: 'desk lamp', limit: 20, cursor: undefined }),
		'?q=desk+lamp&limit=20'
	);
});

test('FR-MSG-01/02 and FR-REQ-04 use the conversation and request response paths', () => {
	assert.equal(routes.openListingConversation.path, routes.listConversations.path);
	assert.equal(routes.openListingConversation.method, 'POST');
	assert.equal(buildPath(routes.getConversation, { id: 'chat' }), '/conversations/chat');
	assert.equal(buildPath(routes.sendMessage, { id: 'chat' }), '/conversations/chat/messages');
	assert.equal(buildPath(routes.markConversationRead, { id: 'chat' }), '/conversations/chat/read');
	assert.equal(routes.markConversationRead.status, 204);
	assert.equal(buildPath(routes.respondToRequest, { id: 'item' }), '/requests/item/responses');
});

test('FR-MSG-02 requires text and derives the sender from the session', () => {
	const { body } = routes.sendMessage;
	assert.deepEqual(v.parse(body, { body: ' Hello ', senderId: 'other' }), { body: 'Hello' });
	assert.equal(v.safeParse(body, { body: '   ' }).success, false);
	assert.equal(v.safeParse(body, { body: 'a'.repeat(1001) }).success, false);
	const clientMessageId = '89351bbf-6992-4cd9-bdb1-c667f50f9a5c';
	assert.equal(v.parse(body, { body: 'Hello', clientMessageId }).clientMessageId, clientMessageId);
	assert.equal(v.safeParse(body, { body: 'Hello', clientMessageId: 'other' }).success, false);
});

test('FR-REQ-04: request responses return a field error for a blank message', () => {
	const route = routes.respondToRequest;
	const result = v.safeParse(route.body, { message: '  ' });
	assert.equal(result.success, false);
	assert.deepEqual(validationErrorBody(route, result.issues).fieldErrors, {
		message: 'Write a message.'
	});
});

const listParts = {
	method: 'GET',
	path: '/things/:id/parts',
	auth: 'user',
	status: 200,
	response: 'page',
	query: PageQuerySchema,
	errors: []
} as const satisfies RouteSpec;

test('a route URL is the API prefix, the filled path and the schema query', () => {
	assert.equal(routeUrl(getThing, { id: '1', partId: '2' }), '/api/v1/things/1/parts/2');
	assert.equal(routeUrl(listParts, { id: '1' }), '/api/v1/things/1/parts');
	assert.equal(
		routeUrl(listParts, { id: '1' }, { limit: 5, cursor: 'a b' }),
		'/api/v1/things/1/parts?limit=5&cursor=a+b'
	);
	assert.equal(
		routeUrl(listParts, { id: '1' }, { limit: '5', cursor: undefined }),
		'/api/v1/things/1/parts?limit=5'
	);
});

const issues = [
	{ message: 'Enter a title.', path: [{ key: 'title' }] },
	{ message: 'Keep the title under 80 characters.', path: [{ key: 'title' }] },
	{ message: 'Choose a photo.', path: [{ key: 'images' }, { key: 2 }, { key: 'id' }] }
];

test('NFR-QUAL-03: a validation answer names the first problem of each field', () => {
	assert.deepEqual(validationErrorBody({}, issues, 'req-1'), {
		code: 'VALIDATION',
		message: 'Check the highlighted fields.',
		fieldErrors: { title: 'Enter a title.', images: 'Choose a photo.' },
		requestId: 'req-1'
	});
});

test('NFR-QUAL-03: a route can summarize, rename fields or answer with one message', () => {
	const summarized = validationErrorBody(
		{
			validation: {
				message: 'Check the listing details.',
				fieldErrors: true,
				fieldErrorAliases: { images: 'photos' }
			}
		},
		issues
	);
	assert.equal(summarized.message, 'Check the listing details.');
	assert.deepEqual(summarized.fieldErrors, {
		title: 'Enter a title.',
		photos: 'Choose a photo.'
	});

	assert.deepEqual(
		validationErrorBody({ validation: { message: 'Unused', fieldErrors: false } }, issues),
		{ code: 'VALIDATION', message: 'Enter a title.' }
	);
});

test('a validation answer without field issues carries one message', () => {
	assert.deepEqual(validationErrorBody({}, [{ message: 'Send a JSON object.' }]), {
		code: 'VALIDATION',
		message: 'Send a JSON object.'
	});
	assert.deepEqual(validationErrorBody({}, []), {
		code: 'VALIDATION',
		message: 'Check the highlighted fields.'
	});
});

test('FR-AUTH-11: each web auth path is the path of the route with the same name', () => {
	for (const [name, path] of Object.entries(AUTH_PATHS)) {
		const route: RouteSpec = routes[name as keyof typeof AUTH_PATHS];
		assert.equal(route.path, path, name);
		assert.equal(route.method, name === 'getMe' ? 'GET' : 'POST', name);
	}
});

test('FR-AUTH-11: only the session restore needs a session; sign-out works with or without one', () => {
	const rules = Object.fromEntries(
		Object.keys(AUTH_PATHS).map((name) => [name, routes[name as keyof typeof AUTH_PATHS].auth])
	);
	assert.deepEqual(rules, {
		register: 'public',
		registerEvaluation: 'public',
		verifyEmail: 'public',
		resendVerification: 'public',
		login: 'public',
		logout: 'optional',
		requestPasswordReset: 'public',
		requestEvaluationPasswordReset: 'public',
		resetPassword: 'public',
		getMe: 'user'
	});
});

test('evaluation signup accepts the usual signup fields and its code only completes signup', () => {
	const name = 'Kim Student';
	const password = 'test password';
	const signInEmail = 'kim@kaist.ac.kr';
	const email = 'evaluation-0123456789abcdef0123456789abcdef@karketplace.invalid';
	const code = '012345';
	assert.deepEqual(
		v.parse(routes.registerEvaluation.body, { name, password, email: signInEmail }),
		{
			name,
			email: signInEmail,
			password
		}
	);
	assert.equal(v.safeParse(routes.registerEvaluation.body, { name, password }).success, false);
	assert.equal(
		v.safeParse(routes.registerEvaluation.body, { name, password, email }).success,
		false
	);
	assert.equal(v.safeParse(routes.verifyEmail.body, { email, code }).success, true);
	assert.equal(
		v.safeParse(routes.verifyEmail.body, {
			email: 'evaluation-0123456789abcdef@karketplace.invalid',
			code
		}).success,
		true
	);
	assert.equal(v.safeParse(routes.register.body, { name, email, password }).success, false);
	assert.equal(v.safeParse(routes.requestPasswordReset.body, { email }).success, false);
});

test('FR-AUTH-10: an evaluation reset is asked for by sign-in address and completed with the generated one', () => {
	const signInEmail = 'kim@kaist.ac.kr';
	const email = 'evaluation-0123456789abcdef0123456789abcdef@karketplace.invalid';
	const code = '012345';
	const password = 'new password';
	const ask = routes.requestEvaluationPasswordReset;
	assert.deepEqual(v.parse(ask.body, { email: signInEmail }), { email: signInEmail });
	assert.equal(v.safeParse(ask.body, { email }).success, false);
	assert.equal(v.safeParse(ask.body, { email: 'kim@gmail.com' }).success, false);
	assert.deepEqual(v.parse(routes.resetPassword.body, { email, code, password }), {
		email,
		code,
		password
	});
	assert.equal(
		v.safeParse(routes.resetPassword.body, { email: 'kim@gmail.com', code, password }).success,
		false
	);
	assert.deepEqual(ask.errors, ['VALIDATION', 'NOT_FOUND', 'RATE_LIMITED']);
});

test('NFR-QUAL-03: a sign-up with problems answers one message per field', () => {
	const result = v.safeParse(routes.register.body, { name: 'K', email: 'kim@gmail.com' });
	assert.equal(result.success, false);
	assert.deepEqual(validationErrorBody(routes.register, result.issues ?? []), {
		code: 'VALIDATION',
		message: 'Check the highlighted fields.',
		fieldErrors: {
			name: 'Enter your name (at least 2 characters).',
			email: 'Use your KAIST email address ending in kaist.ac.kr.',
			password: 'Use at least 8 characters.'
		}
	});
	const login = v.safeParse(routes.login.body, { email: 'kim@kaist.ac.kr' });
	assert.deepEqual(validationErrorBody(routes.login, login.issues ?? []), {
		code: 'VALIDATION',
		message: 'Enter your email and password.',
		fieldErrors: { password: 'Enter your password.' }
	});
});
