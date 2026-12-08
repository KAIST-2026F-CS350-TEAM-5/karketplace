import type { ArrangementStatus, TransactionStatus } from '@karketplace/contracts';

const DETAILS_KEY = 'karketplace:exchange-details';

/**
 * Whether the chat's exchange panel shows its details. The choice is remembered in this browser
 * for every conversation; storage that is unavailable (private mode, server rendering) shows them.
 */
export const exchangeDetailsShown = {
	read(): boolean {
		try {
			return localStorage.getItem(DETAILS_KEY) !== 'hidden';
		} catch {
			return true;
		}
	},
	write(shown: boolean): void {
		try {
			localStorage.setItem(DETAILS_KEY, shown ? 'shown' : 'hidden');
		} catch {
			// Not remembered; the panel still follows the choice until the page changes.
		}
	}
};

export const transactionStatus: Record<TransactionStatus, string> = {
	PROPOSED: 'Proposal pending',
	AGREED: 'Meetup confirmed',
	COMPLETED: 'Completed',
	CANCELED: 'Canceled'
};

export const arrangementStatus: Record<ArrangementStatus, string> = {
	PROPOSED: 'Pending',
	ACCEPTED: 'Accepted',
	REJECTED: 'Declined',
	SUPERSEDED: 'Replaced',
	CANCELED: 'Canceled'
};
