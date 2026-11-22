import { resolve } from '$app/paths';
import type { ConversationLock, ConversationSubject } from '@karketplace/contracts';
import { requestTitle } from '#lib/client/request-board.ts';

export function conversationSubject(subject: ConversationSubject) {
	if (subject.kind === 'LISTING') {
		return {
			label: 'Listing',
			title: subject.listing.title,
			href: resolve('/(app)/listings/[itemId]', { itemId: subject.listing.id })
		};
	}
	return {
		label: 'Request',
		title: requestTitle(subject.request),
		href: resolve('/(app)/requests/[requestId]', { requestId: subject.request.id })
	};
}

export const lockMessage: Record<ConversationLock, string> = {
	SUBJECT_INACTIVE: 'This listing or request is closed.',
	RESERVED_FOR_OTHERS: 'This listing is reserved for another student.',
	SELF_RESTRICTED: 'Your account is restricted from sending messages.',
	COUNTERPART_SUSPENDED: 'Messaging with this account is unavailable.'
};

export const messageTime = new Intl.DateTimeFormat('en-KR', {
	dateStyle: 'medium',
	timeStyle: 'short',
	timeZone: 'Asia/Seoul'
});
