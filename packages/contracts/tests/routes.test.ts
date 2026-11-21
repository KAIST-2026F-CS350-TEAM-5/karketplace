import assert from 'node:assert/strict';
import test from 'node:test';
import {
	PageQuerySchema,
	buildPath,
	buildQueryString,
	routeUrl,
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
