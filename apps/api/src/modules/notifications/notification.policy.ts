/** Notification text and safe app links for inbox entries and account emails. */
import {
	SERVICE_TIME_ZONE,
	type NotificationType,
	type RestrictionScope
} from '@karketplace/contracts';
import { publicPath } from '../../common/http/public-path.js';

export interface NotificationContent {
	type: NotificationType;
	title: string;
	body: string;
	href: string;
}

/** Matches the web's `RESTRICTION_SCOPE_LABELS`. */
export const SCOPE_LABELS: Record<RestrictionScope, string> = {
	POST_CONTENT: 'Posting listings and requests',
	COMMUNICATE: 'Messaging and responding',
	TRANSACT: 'Arranging exchanges',
	ALL: 'All student actions'
};

/** "Mon, Nov 16, 3:00 PM GMT+9": the web's `formatDateTime`, fixed to the service time zone. */
const meetingFormat = new Intl.DateTimeFormat('en-US', {
	timeZone: SERVICE_TIME_ZONE,
	weekday: 'short',
	month: 'short',
	day: 'numeric',
	hour: 'numeric',
	minute: '2-digit',
	timeZoneName: 'short'
});

export function formatMeeting(at: Date): string {
	return meetingFormat.format(at);
}

const characters = new Intl.Segmenter('en', { granularity: 'grapheme' });

/**
 * Message preview, shortened to 80 characters. Characters as a reader sees them (graphemes), so
 * an emoji is never cut in half.
 */
export function messagePreview(text: string): string {
	const chars = Array.from(characters.segment(text), (s) => s.segment);
	return chars.length > 80 ? `${chars.slice(0, 77).join('')}…` : text;
}

const DAY_MS = 86_400_000;

/** "for N days" / "for 1 day" / "until an administrator lifts it". */
export function restrictionDuration(startsAt: Date, endsAt: Date | null): string {
	if (!endsAt) return 'until an administrator lifts it';
	const days = Math.max(1, Math.round((endsAt.getTime() - startsAt.getTime()) / DAY_MS));
	return `for ${days} ${days === 1 ? 'day' : 'days'}`;
}

const conversationHref = (id: string) => `/conversations/${id}`;
const transactionHref = (id: string) => `/transactions/${id}`;

export const NOTIFICATION_TEXT = {
	message: (conversationId: string, senderName: string, text: string): NotificationContent => ({
		type: 'MESSAGE',
		title: 'New message',
		body: `${senderName}: ${messagePreview(text)}`,
		href: conversationHref(conversationId)
	}),
	requestResponse: (
		conversationId: string,
		responderName: string,
		requestTitle: string | null
	): NotificationContent => ({
		type: 'REQUEST_RESPONSE',
		title: 'Someone responded to your request',
		body: `${responderName} responded to “${requestTitle ?? 'your request'}”.`,
		href: conversationHref(conversationId)
	}),
	requestExpired: (requestId: string, requestTitle: string | null): NotificationContent => ({
		type: 'REQUEST_EXPIRED',
		title: 'Request expired',
		body: `“${requestTitle ?? 'Your request'}” passed its deadline and was canceled.`,
		href: `/requests/${requestId}`
	}),
	proposal: (
		conversationId: string,
		proposerName: string,
		listingTitle: string,
		isChange: boolean
	): NotificationContent => ({
		type: 'PROPOSAL',
		title: isChange ? 'Meeting change proposed' : 'New meeting proposal',
		body: `${proposerName} proposed a time for “${listingTitle}”.`,
		href: conversationHref(conversationId)
	}),
	accepted: (
		transactionId: string,
		listingTitle: string,
		scheduledAt: Date,
		isChange: boolean
	): NotificationContent => ({
		type: isChange ? 'ARRANGEMENT_CHANGED' : 'ARRANGEMENT_CONFIRMED',
		title: isChange ? 'Meeting details updated' : 'Exchange confirmed',
		body: `“${listingTitle}” · ${formatMeeting(scheduledAt)}`,
		href: transactionHref(transactionId)
	}),
	declined: (conversationId: string, rejecterName: string): NotificationContent => ({
		type: 'TRANSACTION_CANCELED',
		title: 'Proposal declined',
		body: `${rejecterName} declined your proposed meeting.`,
		href: conversationHref(conversationId)
	}),
	canceledByParticipant: (
		transactionId: string,
		cancelerName: string,
		listingTitle: string
	): NotificationContent => ({
		type: 'TRANSACTION_CANCELED',
		title: 'Exchange canceled',
		body: `${cancelerName} canceled the exchange for “${listingTitle}”.`,
		href: transactionHref(transactionId)
	}),
	canceledBySystem: (
		conversationId: string,
		reason: string,
		listingTitle: string
	): NotificationContent => ({
		type: 'TRANSACTION_CANCELED',
		title: 'Exchange canceled',
		body: `${reason} (“${listingTitle}”)`,
		href: conversationHref(conversationId)
	}),
	completionRequested: (
		transactionId: string,
		confirmerName: string,
		listingTitle: string
	): NotificationContent => ({
		type: 'COMPLETION_REQUESTED',
		title: 'Confirm the exchange',
		body: `${confirmerName} marked “${listingTitle}” as exchanged. Confirm to complete it.`,
		href: transactionHref(transactionId)
	}),
	completed: (transactionId: string, listingTitle: string): NotificationContent => ({
		type: 'TRANSACTION_COMPLETED',
		title: 'Exchange completed',
		body: `“${listingTitle}” is complete. You can now leave a review.`,
		href: transactionHref(transactionId)
	}),
	review: (revieweeId: string, reviewerName: string, rating: number): NotificationContent => ({
		type: 'REVIEW_RECEIVED',
		title: 'You received a review',
		body: `${reviewerName} rated your exchange ${rating} ${rating === 1 ? 'star' : 'stars'}.`,
		href: `/users/${revieweeId}`
	}),
	listingRemoved: (listingId: string, listingTitle: string): NotificationContent => ({
		type: 'CONTENT_REMOVED',
		title: 'Listing removed',
		body: `“${listingTitle}” was removed by an administrator.`,
		href: `/listings/${listingId}`
	}),
	requestRemoved: (requestId: string, requestTitle: string | null): NotificationContent => ({
		type: 'CONTENT_REMOVED',
		title: 'Request removed',
		body: `“${requestTitle ?? 'Your request'}” was removed by an administrator.`,
		href: `/requests/${requestId}`
	}),
	restricted: (
		scope: RestrictionScope,
		startsAt: Date,
		endsAt: Date | null,
		reason: string
	): NotificationContent => ({
		type: 'ACCOUNT_RESTRICTED',
		title: 'Account restriction',
		body: `${SCOPE_LABELS[scope]} restricted ${restrictionDuration(startsAt, endsAt)}. Reason: ${reason}`,
		href: '/notifications'
	}),
	restrictionLifted: (scope: RestrictionScope): NotificationContent => ({
		type: 'ACCOUNT_RESTRICTED',
		title: 'Restriction lifted',
		body: `${SCOPE_LABELS[scope]} is available again.`,
		href: '/notifications'
	}),
	reportResolved: (): NotificationContent => ({
		type: 'REPORT_RESOLVED',
		title: 'Report reviewed',
		body: 'An administrator reviewed your report. Thank you for keeping Karketplace safe.',
		href: '/notifications'
	})
} as const;

/* ---------- account emails (restriction notices) ---------- */

export interface AccountEmail {
	subject: string;
	text: string;
}

const endFormat = meetingFormat;

export function restrictionEmail(
	name: string,
	restriction: { scope: RestrictionScope; reason: string; startsAt: Date; endsAt: Date | null },
	appOrigin: string
): AccountEmail {
	const until = restriction.endsAt
		? `until ${endFormat.format(restriction.endsAt)}`
		: 'until an administrator lifts it';
	return {
		subject: 'Your Karketplace account has been restricted',
		text: [
			`Hello ${name},`,
			'',
			'An administrator restricted your Karketplace account.',
			'',
			`Restricted: ${SCOPE_LABELS[restriction.scope]}`,
			`Duration: ${until}`,
			`Reason: ${restriction.reason}`,
			'',
			'You can still sign in and read your conversations. Details are in your notifications:',
			`${appOrigin}${publicPath('/notifications')}`,
			'',
			'Karketplace'
		].join('\n')
	};
}

export function restrictionLiftedEmail(
	name: string,
	scope: RestrictionScope,
	appOrigin: string
): AccountEmail {
	return {
		subject: 'A restriction on your Karketplace account was lifted',
		text: [
			`Hello ${name},`,
			'',
			`An administrator lifted a restriction on your account. ${SCOPE_LABELS[scope]} is available again.`,
			'',
			`${appOrigin}${publicPath('/notifications')}`,
			'',
			'Karketplace'
		].join('\n')
	};
}

/** Web Push carries nothing private: a fixed text and the inbox link. */
export const PUSH_MESSAGE = {
	title: 'Karketplace',
	body: 'You have a new notification.',
	href: '/notifications'
} as const;
