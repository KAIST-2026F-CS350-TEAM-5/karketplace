import type {
	ModerationActionType,
	ReportReason,
	ReportStatus,
	ReportTargetType,
	RestrictionScope
} from '@karketplace/contracts';

export const REPORT_REASON_LABELS: Record<ReportReason, string> = {
	PROHIBITED_ITEM: 'Prohibited item',
	SCAM_OR_FRAUD: 'Scam or fraud',
	MISLEADING: 'Misleading information',
	HARASSMENT: 'Harassment',
	SPAM: 'Spam',
	UNSAFE_MEETING: 'Unsafe meetup',
	OTHER: 'Other'
};

export const REPORT_TARGET_LABELS: Record<ReportTargetType, string> = {
	LISTING: 'Listing',
	REQUEST: 'Request',
	USER: 'User'
};

export const REPORT_STATUS_LABELS: Record<ReportStatus, string> = {
	OPEN: 'Open',
	RESOLVED: 'Resolved'
};

export const RESTRICTION_LABELS: Record<RestrictionScope, string> = {
	POST_CONTENT: 'Posting listings and requests',
	COMMUNICATE: 'Messaging and responding',
	TRANSACT: 'Arranging exchanges',
	ALL: 'All student actions'
};

export const MODERATION_ACTION_LABELS: Record<ModerationActionType, string> = {
	REMOVE_LISTING: 'Listing removed',
	REMOVE_REQUEST: 'Request removed',
	RESTRICT_USER: 'Account restricted',
	LIFT_RESTRICTION: 'Restriction lifted',
	NO_ACTION: 'Resolved without action'
};
