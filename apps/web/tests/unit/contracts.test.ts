import assert from 'node:assert/strict';
import test from 'node:test';
import {
	isErrorEnvelope,
	isServerErrorCode,
	parseVersionEtag,
	serviceToday,
	versionEtag
} from '@karketplace/contracts';

test('wire errors accept only declared codes and typed optional fields', () => {
	assert.equal(isServerErrorCode('toString'), false);
	assert.equal(isServerErrorCode('NETWORK'), false);
	assert.equal(
		isErrorEnvelope({
			error: {
				code: 'VALIDATION',
				message: 'Check title',
				fieldErrors: { title: 'Required' },
				retryAfter: 5
			}
		}),
		true
	);
	for (const error of [
		{ code: 'future-code', message: 'Raw server detail' },
		{ code: 'VALIDATION', message: 'Invalid', fieldErrors: { title: 42 } },
		{ code: 'RATE_LIMITED', message: 'Wait', retryAfter: 'later' }
	])
		assert.equal(isErrorEnvelope({ error }), false);
});

test('version tags reject malformed or unsafe concurrency values', () => {
	for (const tag of ['"3"', ' W/"3" ', '3']) assert.equal(parseVersionEtag(tag), 3);
	for (const tag of ['"3', '3"', 'W/3', '-1', '9007199254740992', ''])
		assert.equal(parseVersionEtag(tag), null);
	assert.equal(versionEtag(3), '"3"');
	assert.throws(() => versionEtag(-1));
});

test('request deadline validation uses midnight in Korea', () => {
	assert.equal(serviceToday(new Date('2026-11-20T14:59:59.999Z')), '2026-11-20');
	assert.equal(serviceToday(new Date('2026-11-20T15:00:00.000Z')), '2026-11-21');
});
