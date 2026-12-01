/**
 * The conversation rules in `conversation.policy.ts`, called directly: which lock a conversation
 * has and in what order the locks win, how a refused send is reported, who holds a reservation,
 * when an exchange can start, who takes part, and when a listing conversation can be opened.
 */
import type { ListingStatus, RequestStatus, TransactionStatus } from '@karketplace/contracts';
import { describe, expect, it } from 'vitest';
import {
	canStartExchange,
	CONVERSATION_MESSAGES,
	conversationLock,
	holdsReservation,
	isActiveTransaction,
	isParticipant,
	LOCK_MESSAGES,
	openListingDecision,
	otherParticipant,
	sendDecision,
	type LockFacts
} from '../../src/modules/conversations/conversation.policy.js';

const OWNER_ID = 'owner-1';
const COUNTERPART_ID = 'student-2';
const conversation = { ownerId: OWNER_ID, counterpartId: COUNTERPART_ID };

const listing = (status: ListingStatus | null, reservedForThisPair = false): LockFacts => ({
	subject: { kind: 'LISTING', status, reservedForThisPair },
	viewerBlocked: false,
	counterpartBlocked: false
});
const request = (status: RequestStatus | null): LockFacts => ({
	subject: { kind: 'REQUEST', status },
	viewerBlocked: false,
	counterpartBlocked: false
});

describe('FR-MSG-06: a conversation on closed content is read-only', () => {
	it.each(['REMOVED', 'COMPLETED', null] as const)(
		'locks a conversation whose listing is %s',
		(status) => {
			expect(conversationLock(listing(status))).toBe('SUBJECT_INACTIVE');
		}
	);

	it.each(['FULFILLED', 'CANCELED', 'REMOVED', null] as const)(
		'locks a conversation whose request is %s',
		(status) => {
			expect(conversationLock(request(status))).toBe('SUBJECT_INACTIVE');
		}
	);

	it('leaves a conversation on an AVAILABLE listing or an ACTIVE request open', () => {
		expect(conversationLock(listing('AVAILABLE'))).toBeNull();
		expect(conversationLock(request('ACTIVE'))).toBeNull();
	});
});

describe('FR-TRANS-07: a listing reserved for another pair pauses this conversation', () => {
	it('pauses it when the reservation belongs to someone else', () => {
		expect(conversationLock(listing('RESERVED', false))).toBe('RESERVED_FOR_OTHERS');
	});

	it('keeps it open for the pair that holds the reservation', () => {
		expect(conversationLock(listing('RESERVED', true))).toBeNull();
	});

	it('names the reservation holder only when both ids match this pair', () => {
		expect(
			holdsReservation({ providerId: OWNER_ID, receiverId: COUNTERPART_ID }, conversation)
		).toBe(true);
		expect(holdsReservation({ providerId: OWNER_ID, receiverId: 'student-3' }, conversation)).toBe(
			false
		);
		expect(
			holdsReservation({ providerId: 'owner-9', receiverId: COUNTERPART_ID }, conversation)
		).toBe(false);
		expect(
			holdsReservation({ providerId: COUNTERPART_ID, receiverId: OWNER_ID }, conversation)
		).toBe(false);
		expect(holdsReservation(null, conversation)).toBe(false);
		expect(holdsReservation(undefined, conversation)).toBe(false);
	});
});

describe('BR-10: a restricted student cannot send, and nobody can send to one', () => {
	it('locks the conversation for a viewer restricted from messaging', () => {
		expect(conversationLock({ ...listing('AVAILABLE'), viewerBlocked: true })).toBe(
			'SELF_RESTRICTED'
		);
	});

	it('locks it when the other student is restricted', () => {
		expect(conversationLock({ ...listing('AVAILABLE'), counterpartBlocked: true })).toBe(
			'COUNTERPART_SUSPENDED'
		);
	});

	it('reports the first lock that applies, in the contract order', () => {
		const everything: LockFacts = {
			...listing('REMOVED'),
			viewerBlocked: true,
			counterpartBlocked: true
		};
		expect(conversationLock(everything)).toBe('SUBJECT_INACTIVE');
		expect(conversationLock({ ...everything, ...listing('RESERVED'), viewerBlocked: true })).toBe(
			'RESERVED_FOR_OTHERS'
		);
		expect(
			conversationLock({ ...listing('AVAILABLE'), viewerBlocked: true, counterpartBlocked: true })
		).toBe('SELF_RESTRICTED');
	});
});

describe('FR-MSG-06: a refused message says why, with the code the contract lists', () => {
	it('accepts a message when nothing locks the conversation', () => {
		expect(sendDecision(null)).toEqual({ ok: true });
	});

	it('answers RESTRICTED to a restricted sender', () => {
		expect(sendDecision('SELF_RESTRICTED')).toEqual({
			ok: false,
			code: 'RESTRICTED',
			message: LOCK_MESSAGES.SELF_RESTRICTED
		});
	});

	it.each(['SUBJECT_INACTIVE', 'RESERVED_FOR_OTHERS', 'COUNTERPART_SUSPENDED'] as const)(
		'answers CONFLICT with the lock message for %s',
		(lock) => {
			expect(sendDecision(lock)).toEqual({
				ok: false,
				code: 'CONFLICT',
				message: LOCK_MESSAGES[lock]
			});
		}
	);
});

describe('FR-EX-01: an exchange can be proposed only from an open listing conversation', () => {
	const open = {
		subject: listing('AVAILABLE').subject,
		transactionStatus: null as TransactionStatus | null,
		lock: null,
		viewerTransactBlocked: false
	};

	it('allows it on an AVAILABLE listing with no active transaction and no lock', () => {
		expect(canStartExchange(open)).toBe(true);
		expect(canStartExchange({ ...open, transactionStatus: 'CANCELED' })).toBe(true);
		expect(canStartExchange({ ...open, transactionStatus: 'COMPLETED' })).toBe(true);
	});

	it.each(['PROPOSED', 'AGREED'] as const)(
		'refuses it while a %s transaction is open',
		(status) => {
			expect(isActiveTransaction(status)).toBe(true);
			expect(canStartExchange({ ...open, transactionStatus: status })).toBe(false);
		}
	);

	it('refuses it on a request conversation, a listing not AVAILABLE, a locked conversation or a blocked viewer', () => {
		expect(canStartExchange({ ...open, subject: request('ACTIVE').subject })).toBe(false);
		expect(canStartExchange({ ...open, subject: listing('RESERVED', true).subject })).toBe(false);
		expect(canStartExchange({ ...open, lock: 'COUNTERPART_SUSPENDED' })).toBe(false);
		expect(canStartExchange({ ...open, viewerTransactBlocked: true })).toBe(false);
	});
});

describe('NFR-SEC-03: only the two participants take part in a conversation', () => {
	it('recognises the owner and the counterpart and nobody else', () => {
		expect(isParticipant(conversation, OWNER_ID)).toBe(true);
		expect(isParticipant(conversation, COUNTERPART_ID)).toBe(true);
		expect(isParticipant(conversation, 'student-3')).toBe(false);
	});

	it('gives each participant the other one', () => {
		expect(otherParticipant(conversation, OWNER_ID)).toBe(COUNTERPART_ID);
		expect(otherParticipant(conversation, COUNTERPART_ID)).toBe(OWNER_ID);
	});
});

describe('FR-MSG-01: a student opens a conversation only on another student’s available listing', () => {
	it('opens one on an AVAILABLE listing of someone else', () => {
		expect(openListingDecision({ ownerId: OWNER_ID, status: 'AVAILABLE' }, COUNTERPART_ID)).toEqual(
			{
				ok: true
			}
		);
	});

	it('refuses the owner, whatever the status', () => {
		for (const status of ['AVAILABLE', 'RESERVED', 'REMOVED'] as const)
			expect(openListingDecision({ ownerId: OWNER_ID, status }, OWNER_ID)).toEqual({
				ok: false,
				code: 'FORBIDDEN',
				message: CONVERSATION_MESSAGES.ownListing
			});
	});

	it('refuses a RESERVED listing with its own message', () => {
		expect(openListingDecision({ ownerId: OWNER_ID, status: 'RESERVED' }, COUNTERPART_ID)).toEqual({
			ok: false,
			code: 'CONFLICT',
			message: CONVERSATION_MESSAGES.listingReserved
		});
	});

	it.each(['COMPLETED', 'REMOVED'] as const)('refuses a %s listing as unavailable', (status) => {
		expect(openListingDecision({ ownerId: OWNER_ID, status }, COUNTERPART_ID)).toEqual({
			ok: false,
			code: 'CONFLICT',
			message: CONVERSATION_MESSAGES.listingUnavailable
		});
	});
});
