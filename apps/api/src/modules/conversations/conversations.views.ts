import type {
	ConversationSubject,
	ListingSnippet,
	Message,
	RequestSnippet
} from '@karketplace/contracts';
import type { ConversationRecord, MessageRecord } from './conversation.repository.js';
import type { LockFacts } from './conversation.policy.js';

export function toMessageView(record: MessageRecord): Message {
	return {
		id: record.id,
		conversationId: record.conversationId,
		senderId: record.senderId,
		...(record.actorId ? { actorId: record.actorId } : {}),
		body: record.body,
		createdAt: record.createdAt.toISOString()
	};
}

/** The snippets a page of conversations refers to, loaded in batches. */
export interface SubjectSnippets {
	listings: ReadonlyMap<string, ListingSnippet>;
	requests: ReadonlyMap<string, RequestSnippet>;
}

/**
 * The contract subject as `viewerId` (a participant) sees it; throws if the subject row is missing
 * (foreign keys forbid it). Photos of a REMOVED listing are served only to its owner in the conversation view. The counterpart gets `imageUrl: null` instead of a URL that
 * answers 404.
 */
export function toSubjectView(
	conversation: ConversationRecord,
	snippets: SubjectSnippets,
	viewerId: string
): ConversationSubject {
	if (conversation.listingId) {
		const listing = snippets.listings.get(conversation.listingId);
		if (!listing) throw new Error(`Listing ${conversation.listingId} of a conversation is missing`);
		const hidePhoto = listing.status === 'REMOVED' && listing.ownerId !== viewerId;
		return { kind: 'LISTING', listing: hidePhoto ? { ...listing, imageUrl: null } : listing };
	}
	const request = conversation.requestId
		? snippets.requests.get(conversation.requestId)
		: undefined;
	if (!request) throw new Error(`Request of conversation ${conversation.id} is missing`);
	return { kind: 'REQUEST', request };
}

/** The subject part of the lock facts. */
export function subjectFacts(
	conversation: ConversationRecord,
	snippets: SubjectSnippets,
	reservedForThisPair: boolean
): LockFacts['subject'] {
	if (conversation.listingId) {
		return {
			kind: 'LISTING',
			status: snippets.listings.get(conversation.listingId)?.status ?? null,
			reservedForThisPair
		};
	}
	return {
		kind: 'REQUEST',
		status: conversation.requestId
			? (snippets.requests.get(conversation.requestId)?.status ?? null)
			: null
	};
}
