import type { ArrangementStatus, TransactionStatus } from '@karketplace/contracts';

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
