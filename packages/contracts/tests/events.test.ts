import assert from 'node:assert/strict';
import test from 'node:test';
import {
	SERVER_EVENT_TYPES,
	parseServerEvent,
	serializeServerEvent,
	type ServerEvent
} from '../src/index.ts';

const samples: ServerEvent[] = [
	{ type: 'message.created', conversationId: 'c1', messageId: 'm1' },
	{ type: 'notification.created', notificationId: 'n1' },
	{ type: 'unread.changed' },
	{ type: 'conversation.updated', conversationId: 'c1' },
	{ type: 'transaction.updated', transactionId: 't1', conversationId: 'c1' },
	{ type: 'listing.updated', listingId: 'l1' },
	{ type: 'request.updated', requestId: 'r1' },
	{ type: 'report.updated', reportId: 'p1' },
	{ type: 'account.updated' },
	{ type: 'session.revoked', reason: 'LOGOUT' }
];

test('every listed socket event survives a round trip', () => {
	assert.deepEqual(
		samples.map((event) => event.type),
		[...SERVER_EVENT_TYPES]
	);
	for (const event of samples)
		assert.deepEqual(parseServerEvent(serializeServerEvent(event)), event);
});

test('NFR-SEC-04: an event carries ids and a reason only, never private text', () => {
	const leaked = parseServerEvent(
		JSON.stringify({
			type: 'message.created',
			conversationId: 'c1',
			messageId: 'm1',
			body: 'See you at the north gate',
			email: 'student@kaist.ac.kr'
		})
	);
	assert.deepEqual(leaked, { type: 'message.created', conversationId: 'c1', messageId: 'm1' });
	for (const event of samples)
		for (const key of Object.keys(event))
			assert.match(key, /^(type|reason|[a-z]+Id)$/, `${event.type}.${key}`);
});

test('a frame that is not a known event is rejected', () => {
	for (const frame of [
		'not json',
		'null',
		'[]',
		JSON.stringify({ type: 'listing.deleted', listingId: 'l1' }),
		JSON.stringify({ type: 'listing.updated' }),
		JSON.stringify({ type: 'listing.updated', listingId: '' }),
		JSON.stringify({ type: 'session.revoked', reason: 'EXPIRED' })
	])
		assert.equal(parseServerEvent(frame), null, frame);
});
