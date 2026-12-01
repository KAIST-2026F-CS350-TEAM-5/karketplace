/**
 * Conversation rules, pure (no I/O). Reading and sending use the same `conversationLock`, so a
 * conversation never shows as writable and then refuses a message (or the reverse).
 *
 * The lock is the first rule of `LOCK_RULES` that applies, in the contract's order:
 *
 *   lock                    applies when
 *   SUBJECT_INACTIVE        listing REMOVED or COMPLETED (or gone); request not ACTIVE (effective)
 *   RESERVED_FOR_OTHERS     listing RESERVED and this conversation's pair does not hold the
 *                           reservation (no holder known counts as "others")
 *   SELF_RESTRICTED         the viewer is blocked from COMMUNICATE (or ALL)
 *   COUNTERPART_SUSPENDED   the other participant is blocked from COMMUNICATE (or ALL)
 *
 * Locks are computed on every read from the subject's current status, so listing and request
 * changes need no write to conversation rows.
 */
import type {
	ConversationLock,
	ListingStatus,
	RequestStatus,
	TransactionStatus
} from '@karketplace/contracts';

/** The facts the lock depends on, gathered by the service. */
export interface LockFacts {
	subject:
		| { kind: 'LISTING'; status: ListingStatus | null; reservedForThisPair: boolean }
		| { kind: 'REQUEST'; status: RequestStatus | null };
	viewerBlocked: boolean;
	counterpartBlocked: boolean;
}

interface LockRule {
	readonly lock: ConversationLock;
	readonly applies: (facts: LockFacts) => boolean;
}

export const LOCK_RULES: readonly LockRule[] = [
	{
		lock: 'SUBJECT_INACTIVE',
		applies: ({ subject }) =>
			subject.kind === 'LISTING'
				? subject.status === null || subject.status === 'REMOVED' || subject.status === 'COMPLETED'
				: subject.status !== 'ACTIVE'
	},
	{
		lock: 'RESERVED_FOR_OTHERS',
		applies: ({ subject }) =>
			subject.kind === 'LISTING' && subject.status === 'RESERVED' && !subject.reservedForThisPair
	},
	{ lock: 'SELF_RESTRICTED', applies: (facts) => facts.viewerBlocked },
	{ lock: 'COUNTERPART_SUSPENDED', applies: (facts) => facts.counterpartBlocked }
];

export function conversationLock(facts: LockFacts): ConversationLock | null {
	return LOCK_RULES.find((rule) => rule.applies(facts))?.lock ?? null;
}

export const LOCK_MESSAGES: Readonly<Record<ConversationLock, string>> = {
	SUBJECT_INACTIVE: 'This listing or request is closed, so the conversation is read-only.',
	RESERVED_FOR_OTHERS: 'This item is reserved for another exchange, so new messages are paused.',
	SELF_RESTRICTED: 'Your account is currently restricted from messaging.',
	COUNTERPART_SUSPENDED: 'The other student cannot receive messages right now.'
};

/** `sendMessage`: SELF_RESTRICTED → RESTRICTED, any other lock → CONFLICT, both with the lock message. */
export function sendDecision(
	lock: ConversationLock | null
): { ok: true } | { ok: false; code: 'RESTRICTED' | 'CONFLICT'; message: string } {
	if (lock === null) return { ok: true };
	return {
		ok: false,
		code: lock === 'SELF_RESTRICTED' ? 'RESTRICTED' : 'CONFLICT',
		message: LOCK_MESSAGES[lock]
	};
}

/**
 * Whether the reservation holder (provider = listing owner, receiver = the other student) is the
 * pair of this conversation. One conversation exists per (listing, counterpart), so the pair
 * identifies the conversation.
 */
export function holdsReservation(
	holder: { providerId: string; receiverId: string } | null | undefined,
	conversation: { ownerId: string; counterpartId: string }
): boolean {
	return (
		!!holder &&
		holder.providerId === conversation.ownerId &&
		holder.receiverId === conversation.counterpartId
	);
}

export function isActiveTransaction(status: TransactionStatus): boolean {
	return status === 'PROPOSED' || status === 'AGREED';
}

/**
 * `canStartExchange`: listing conversation, listing AVAILABLE, no active transaction in this
 * conversation, no lock, and the viewer not blocked from TRANSACT.
 */
export function canStartExchange(input: {
	subject: LockFacts['subject'];
	transactionStatus: TransactionStatus | null;
	lock: ConversationLock | null;
	viewerTransactBlocked: boolean;
}): boolean {
	return (
		input.subject.kind === 'LISTING' &&
		input.subject.status === 'AVAILABLE' &&
		(input.transactionStatus === null || !isActiveTransaction(input.transactionStatus)) &&
		input.lock === null &&
		!input.viewerTransactBlocked
	);
}

export function isParticipant(
	conversation: { ownerId: string; counterpartId: string },
	userId: string
): boolean {
	return conversation.ownerId === userId || conversation.counterpartId === userId;
}

/** The other participant, seen from `userId`. */
export function otherParticipant(
	conversation: { ownerId: string; counterpartId: string },
	userId: string
): string {
	return conversation.ownerId === userId ? conversation.counterpartId : conversation.ownerId;
}

/** `openListingConversation` checks on the listing, in the route comment's order. */
export function openListingDecision(
	listing: { ownerId: string; status: ListingStatus },
	actorId: string
): { ok: true } | { ok: false; code: 'FORBIDDEN' | 'CONFLICT'; message: string } {
	if (listing.ownerId === actorId) {
		return { ok: false, code: 'FORBIDDEN', message: CONVERSATION_MESSAGES.ownListing };
	}
	if (listing.status === 'RESERVED') {
		return { ok: false, code: 'CONFLICT', message: CONVERSATION_MESSAGES.listingReserved };
	}
	if (listing.status !== 'AVAILABLE') {
		return { ok: false, code: 'CONFLICT', message: CONVERSATION_MESSAGES.listingUnavailable };
	}
	return { ok: true };
}

export const CONVERSATION_MESSAGES = {
	notFound: 'This conversation does not exist or you are not a participant.',
	listingNotFound: 'This listing does not exist.',
	ownListing: 'This is your own listing.',
	listingReserved:
		'This item is reserved for another exchange. You can message the owner if it becomes available again.',
	listingUnavailable: 'This listing is no longer available.',
	ownerBlocked: 'The owner cannot receive messages right now.'
} as const;
