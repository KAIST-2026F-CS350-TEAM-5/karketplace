/**
 * Server-to-client events on the WebSocket at `/ws`.
 *
 * - The socket is one-way: the browser never sends application frames (messages are sent by
 *   `POST /conversations/{id}/messages`). Keep-alive uses WebSocket ping/pong.
 * - Each frame is one JSON text message holding one `ServerEvent`.
 * - Events say *what changed* and carry ids only, never message bodies, meeting locations, emails
 *   or other private content. The browser refetches through the REST routes, which check access.
 * - The API sends an event only to the users entitled to the record (participants, the owner,
 *   administrators for reports). A missed event is never the only copy: on reconnect the browser
 *   refetches what is on screen.
 */
import * as v from 'valibot';

export const SESSION_REVOKED_REASONS = ['LOGOUT'] as const;
export type SessionRevokedReason = (typeof SESSION_REVOKED_REASONS)[number];

const id = v.pipe(v.string(), v.nonEmpty());

/** Valibot schema of every event; the browser parses frames with `parseServerEvent`. */
export const ServerEventSchema = v.variant('type', [
	/**
	 * A message (from a student or the system) was stored in a conversation.
	 * To: both participants. Refetch the conversation, the conversation list and unread counts.
	 */
	v.object({ type: v.literal('message.created'), conversationId: id, messageId: id }),
	/**
	 * A notification was added to the recipient's inbox.
	 * To: the recipient. Refetch notifications and unread counts.
	 */
	v.object({ type: v.literal('notification.created'), notificationId: id }),
	/**
	 * The user's unread counters changed without a new record (read in another tab, mark all read).
	 * To: that user. Refetch unread counts.
	 */
	v.object({ type: v.literal('unread.changed') }),
	/**
	 * A conversation's lock, subject or exchange availability changed, or a new conversation was
	 * created for this user (a request response). To: both participants.
	 */
	v.object({ type: v.literal('conversation.updated'), conversationId: id }),
	/**
	 * A transaction or one of its exchange arrangements changed (proposed, accepted, rejected,
	 * withdrawn, canceled, confirmed, completed, overdue). To: both participants.
	 */
	v.object({
		type: v.literal('transaction.updated'),
		transactionId: id,
		conversationId: id
	}),
	/**
	 * A listing changed status, content or version (edited, reserved, released, completed,
	 * removed). To: the owner and the participants of its conversations.
	 */
	v.object({ type: v.literal('listing.updated'), listingId: id }),
	/**
	 * An item request changed (edited, fulfilled, canceled, expired, removed).
	 * To: the requester and the participants of its conversations.
	 */
	v.object({ type: v.literal('request.updated'), requestId: id }),
	/** A report was created or changed. To: administrators. */
	v.object({ type: v.literal('report.updated'), reportId: id }),
	/**
	 * The signed-in account changed (restriction added, lifted or expired; role changed).
	 * To: that user. Refetch `GET /me`.
	 */
	v.object({ type: v.literal('account.updated') }),
	/**
	 * The session this socket belongs to ended (signed out in another tab). To: that user's
	 * sockets. The browser drops private data and shows the signed-out state; the API closes the
	 * socket right after sending it.
	 */
	v.object({
		type: v.literal('session.revoked'),
		reason: v.picklist(SESSION_REVOKED_REASONS)
	})
]);

export type ServerEvent = v.InferOutput<typeof ServerEventSchema>;
export type ServerEventType = ServerEvent['type'];
export type ServerEventOf<T extends ServerEventType> = Extract<ServerEvent, { type: T }>;

export const SERVER_EVENT_TYPES = [
	'message.created',
	'notification.created',
	'unread.changed',
	'conversation.updated',
	'transaction.updated',
	'listing.updated',
	'request.updated',
	'report.updated',
	'account.updated',
	'session.revoked'
] as const satisfies readonly ServerEventType[];

/** Parse one socket frame. Returns `null` for anything that is not a known event. */
export function parseServerEvent(frame: string): ServerEvent | null {
	let json: unknown;
	try {
		json = JSON.parse(frame);
	} catch {
		return null;
	}
	const result = v.safeParse(ServerEventSchema, json);
	return result.success ? result.output : null;
}

/**
 * Serialize an event for sending (API side). The frame is built from the schema's output, so only
 * the declared fields of that event type reach the wire, whatever else the value carries. A value
 * that is not a valid event (for example an empty id) throws instead of being sent.
 */
export function serializeServerEvent(event: ServerEvent): string {
	return JSON.stringify(v.parse(ServerEventSchema, event));
}
