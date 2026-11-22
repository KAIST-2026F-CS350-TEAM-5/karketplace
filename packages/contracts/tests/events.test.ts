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

const declaredKeys: Record<ServerEvent['type'], string[]> = {
	'message.created': ['conversationId', 'messageId', 'type'],
	'notification.created': ['notificationId', 'type'],
	'unread.changed': ['type'],
	'conversation.updated': ['conversationId', 'type'],
	'transaction.updated': ['conversationId', 'transactionId', 'type'],
	'listing.updated': ['listingId', 'type'],
	'request.updated': ['requestId', 'type'],
	'report.updated': ['reportId', 'type'],
	'account.updated': ['type'],
	'session.revoked': ['reason', 'type']
};

const frameKeys = (frame: string) => Object.keys(JSON.parse(frame) as object).sort();

test('NFR-SEC-04: a sent frame holds only the declared fields of its event', () => {
	for (const event of samples) {
		const carrying = {
			...event,
			body: 'See you at the north gate',
			email: 'student@kaist.ac.kr',
			location: 'N1 lobby',
			userId: 'u1'
		} as ServerEvent;
		assert.deepEqual(frameKeys(serializeServerEvent(carrying)), declaredKeys[event.type]);
		assert.deepEqual(frameKeys(serializeServerEvent(event)), declaredKeys[event.type]);
	}
	for (const keys of Object.values(declaredKeys))
		for (const key of keys) assert.match(key, /^(type|reason|[a-z]+Id)$/);
});

test('a value that is not a valid event is never sent', () => {
	for (const event of [
		{ type: 'listing.updated', listingId: '' },
		{ type: 'listing.updated' },
		{ type: 'listing.deleted', listingId: 'l1' },
		{ type: 'session.revoked', reason: 'EXPIRED' }
	])
		assert.throws(() => serializeServerEvent(event as ServerEvent), JSON.stringify(event));
});

test('NFR-SEC-04: a received frame is reduced to the declared fields', () => {
	const received = parseServerEvent(
		JSON.stringify({
			type: 'message.created',
			conversationId: 'c1',
			messageId: 'm1',
			body: 'See you at the north gate',
			email: 'student@kaist.ac.kr'
		})
	);
	assert.deepEqual(received, { type: 'message.created', conversationId: 'c1', messageId: 'm1' });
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
