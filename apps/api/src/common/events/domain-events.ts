/**
 * The domain event catalogue: everything a module announces after its change commits. The
 * notifications module subscribes and turns events into inbox rows (`NotificationType`), socket
 * events (`events.ts` in contracts) and, for account matters, emails. Other modules never write
 * notifications or socket events directly.
 *
 * Rules for payloads: ids, enums, booleans and timestamps only. Never message bodies, meeting
 * locations, emails, names, reasons, codes or tokens: subscribers load what they need, and the
 * logging subscriber prints payloads.
 *
 * Adding an event: add one entry to `DomainEventMap` (name `<aggregate>.<past-tense verb>`), with
 * a comment saying what it leads to. Publish it with `eventBus.publish('listing.changed', {...})`.
 */
import type {
	ListingStatus,
	NotificationType,
	ReportTargetType,
	RequestStatus,
	RestrictionScope
} from '@karketplace/contracts';

export interface DomainEventMap {
	/* ---------- conversations and messages ---------- */

	/** A student sent a message. → MESSAGE to `recipientId`; `message.created` to both. */
	'message.sent': {
		conversationId: string;
		messageId: string;
		senderId: string;
		recipientId: string;
	};
	/** The system posted a message (proposal accepted, completion, ...). → `message.created` to both. */
	'message.systemPosted': { conversationId: string; messageId: string; participantIds: string[] };
	/** A listing conversation was opened. → `conversation.updated` to both. */
	'conversation.opened': { conversationId: string; ownerId: string; counterpartId: string };
	/**
	 * A user marked a conversation read (`PUT /conversations/:id/read`; published on every call).
	 * → the notifications module marks that user's unread notifications with `href`
	 * `/conversations/{conversationId}` read, then sends `unread.changed` to the user only if
	 * `messagesChanged` is true or it marked any notification (the route is idempotent).
	 */
	'conversation.read': { conversationId: string; userId: string; messagesChanged: boolean };
	/**
	 * A Request Response was sent (conversation created or reused, first message stored).
	 * → REQUEST_RESPONSE to `requesterId`; `message.created` (+ `conversation.updated` if created).
	 */
	'request.responded': {
		requestId: string;
		conversationId: string;
		messageId: string;
		responderId: string;
		requesterId: string;
		conversationCreated: boolean;
	};

	/* ---------- listings and item requests ---------- */

	/**
	 * A listing changed (created, edited, reserved, released, completed, removed).
	 * → `listing.updated` to the owner and the participants of its conversations.
	 */
	'listing.changed': { listingId: string; ownerId: string };
	/**
	 * A listing's status changed (published alongside `listing.changed`). Status decides the
	 * conversation lock (REMOVED/COMPLETED → read-only, RESERVED → paused for other conversations),
	 * so → `conversation.updated` to the participants of the listing's conversations.
	 * `actorId` is `null` when another module (exchange) caused it.
	 */
	'listing.statusChanged': {
		listingId: string;
		ownerId: string;
		from: ListingStatus;
		to: ListingStatus;
		actorId: string | null;
	};
	/**
	 * An item request changed (created, edited, fulfilled, canceled, expired, removed).
	 * → `request.updated` to the requester and the participants of its conversations
	 * (`ConversationQueryService.participantIdsOfRequest`).
	 */
	'request.changed': { requestId: string; requesterId: string };
	/**
	 * An item request's status changed (published alongside `request.changed`). A request that is
	 * not ACTIVE makes its conversations read-only (SUBJECT_INACTIVE), so → `conversation.updated`
	 * to the participants of the request's conversations. `actorId` is `null` for the expiry job.
	 */
	'request.statusChanged': {
		requestId: string;
		requesterId: string;
		from: RequestStatus;
		to: RequestStatus;
		actorId: string | null;
	};
	/** The expiry job closed a request past its deadline. → REQUEST_EXPIRED to the requester. */
	'request.expired': { requestId: string; requesterId: string };

	/* ---------- exchange ---------- */
	// Every `exchange.*` and `transaction.*` event below also means `transaction.updated`
	// { transactionId, conversationId } to both participants, and `conversation.updated` for that
	// conversation (its `transaction` and `canStartExchange` changed). Participants are the
	// transaction's provider and receiver (`ExchangeQueryService.findById`).

	/**
	 * A participant proposed a meeting (first proposal or a change).
	 * → PROPOSAL to `recipientId`; `transaction.updated` to both.
	 */
	'exchange.proposed': {
		transactionId: string;
		conversationId: string;
		arrangementId: string;
		proposerId: string;
		recipientId: string;
		isChange: boolean;
	};
	/**
	 * A proposal was accepted. → ARRANGEMENT_CONFIRMED (first) or ARRANGEMENT_CHANGED (change) to
	 * both participants; `transaction.updated`; `listing.updated` when the listing got reserved.
	 */
	'exchange.accepted': {
		transactionId: string;
		conversationId: string;
		arrangementId: string;
		listingId: string;
		acceptedById: string;
		participantIds: string[];
		isChange: boolean;
	};
	/** A proposal was declined. → TRANSACTION_CANCELED ("Proposal declined") to `proposerId`. */
	'exchange.rejected': {
		transactionId: string;
		conversationId: string;
		arrangementId: string;
		rejectedById: string;
		proposerId: string;
		transactionCanceled: boolean;
	};
	/** The proposer withdrew a proposal. → `transaction.updated` only (no notification). */
	'exchange.withdrawn': {
		transactionId: string;
		conversationId: string;
		arrangementId: string;
		withdrawnById: string;
		participantIds: string[];
		transactionCanceled: boolean;
	};
	/**
	 * The overdue job canceled a change proposal on an AGREED transaction because its proposed time
	 * passed unanswered (the agreement stays). → `transaction.updated` to both; no notification.
	 * (A first proposal that expires cancels its transaction: `transaction.canceled` instead.)
	 */
	'exchange.expired': {
		transactionId: string;
		conversationId: string;
		arrangementId: string;
		participantIds: string[];
	};
	/**
	 * A transaction was canceled by a participant (`canceledById`) or the system (`null`: listing
	 * removed, reserved elsewhere, external completion, overdue). → TRANSACTION_CANCELED to
	 * `notifyUserIds`; `transaction.updated` to both.
	 */
	'transaction.canceled': {
		transactionId: string;
		conversationId: string;
		listingId: string;
		canceledById: string | null;
		participantIds: string[];
		notifyUserIds: string[];
	};
	/** One participant confirmed completion. → COMPLETION_REQUESTED to `otherId`. */
	'transaction.completionConfirmed': {
		transactionId: string;
		conversationId: string;
		confirmerId: string;
		otherId: string;
	};
	/** Both confirmed. → TRANSACTION_COMPLETED to both; `listing.updated`. */
	'transaction.completed': {
		transactionId: string;
		conversationId: string;
		listingId: string;
		participantIds: string[];
	};

	/* ---------- reviews ---------- */

	/** → REVIEW_RECEIVED to the reviewee. */
	'review.created': {
		reviewId: string;
		transactionId: string;
		reviewerId: string;
		revieweeId: string;
	};

	/* ---------- reports and moderation ---------- */

	/**
	 * A report was created or changed (every moderation action, resolve). → `report.updated`
	 * { reportId } to administrators (`{ admins: true }` audience). No notification.
	 */
	'report.changed': { reportId: string };
	/**
	 * A report was resolved (published with `report.changed`). → REPORT_RESOLVED "Report reviewed" /
	 * "An administrator reviewed your report. Thank you for keeping Karketplace safe." to the
	 * reporter (href `/notifications`).
	 */
	'report.resolved': { reportId: string; reporterId: string };
	/**
	 * An administrator removed reported content (published with `report.changed`; the listing or
	 * request module already published its own `*.changed` / `*.statusChanged`, and the exchange
	 * module `transaction.canceled` for each open transaction). → CONTENT_REMOVED to `ownerId`:
	 * "Listing removed" / "“{title}” was removed by an administrator." (href `/listings/{id}`), or
	 * "Request removed" / "“{title ?? 'Your request'}” was removed by an administrator."
	 * (href `/requests/{id}`).
	 */
	'content.removed': {
		reportId: string;
		targetType: Exclude<ReportTargetType, 'USER'>;
		targetId: string;
		ownerId: string;
	};
	/**
	 * A restriction was created. → ACCOUNT_RESTRICTED "Account restriction" /
	 * "{scope label} restricted for N days. Reason: {reason}" (or "until an administrator lifts it")
	 * to the user, plus the restriction Account Email; load the row for scope, end and reason.
	 * Do NOT send `account.updated` for this event: the moderation module also calls
	 * `RestrictionPolicy.restrictionsChanged`, which publishes `account.changed` (→ `account.updated`).
	 */
	'user.restricted': {
		restrictionId: string;
		userId: string;
		reportId: string | null;
		scope: RestrictionScope;
		endsAt: string | null;
	};
	/**
	 * A restriction was lifted. → ACCOUNT_RESTRICTED "Restriction lifted" / "{scope label} is
	 * available again." to the user. `account.updated` comes from the `account.changed` that
	 * `restrictionsChanged` publishes alongside; do not send a second one.
	 */
	'user.restrictionLifted': { restrictionId: string; userId: string; reportId: string | null };
	/** A temporary restriction ran out (job). → `account.updated`. */
	'user.restrictionExpired': { restrictionId: string; userId: string };

	/* ---------- accounts and sessions ---------- */

	/** Role changed (admin:grant) or other account data. → `account.updated`. */
	'account.changed': { userId: string };
	/** A session ended (logout). → `session.revoked` to that user's sockets, then close them. */
	'session.revoked': { userId: string; jti: string };
	/**
	 * The password was reset: every token issued before now is rejected (`tokenVersion` bumped).
	 * → close all of that user's sockets (no notification; they were not signed out by choice).
	 */
	'user.passwordReset': { userId: string };

	/* ---------- notifications ---------- */

	/**
	 * A user's unread counters dropped without a new record: one or all notifications marked read,
	 * or a conversation read that moved the read marker or cleared its message notifications.
	 * Published by the notifications module only when something changed. → `unread.changed`.
	 */
	'notifications.read': { userId: string };
	/**
	 * Emitted by the notifications module itself after it stored an inbox row.
	 * → `notification.created` to the recipient (and Web Push through the push port).
	 */
	'notification.created': { notificationId: string; recipientId: string; type: NotificationType };
}

export type DomainEventName = keyof DomainEventMap;

export type DomainEvent<N extends DomainEventName = DomainEventName> = {
	[K in N]: { readonly name: K; readonly payload: DomainEventMap[K]; readonly occurredAt: Date };
}[N];
