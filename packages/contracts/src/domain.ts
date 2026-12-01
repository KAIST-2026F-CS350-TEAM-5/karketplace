/**
 * Karketplace domain model as it crosses the wire between `apps/web` and `apps/api`.
 *
 * Shapes follow SDD 5.3.2 (entities) and 5.4.1 (camelCase JSON, UPPER_SNAKE_CASE enums, ISO 8601
 * UTC timestamps, string ids). These are response view models, not database rows: the API maps
 * its records onto them, and the web app renders them as they are.
 *
 * Glossary terms: a Student lists items (Listing) or posts an Item Request; a Conversation is
 * about exactly one of them; a Transaction records one exchange of a listing between its Provider
 * (owner) and a Receiver; an Exchange Arrangement is a proposed or agreed time and place.
 */

export type Id = string;
/** ISO 8601 UTC timestamp, e.g. `2026-11-11T09:30:00Z`. */
export type IsoDateTime = string;
/** Calendar date `yyyy-mm-dd` (item request deadlines), in the service time zone. */
export type IsoDate = string;

export const CATEGORIES = [
	'ELECTRONICS',
	'BOOKS',
	'FURNITURE',
	'STATIONERY',
	'DORM_ESSENTIALS',
	'OTHER'
] as const;
export type Category = (typeof CATEGORIES)[number];

export const CONDITIONS = ['NEW', 'LIKE_NEW', 'USED'] as const;
export type Condition = (typeof CONDITIONS)[number];

export const EXCHANGE_TYPES = ['SALE', 'GIVEAWAY'] as const;
export type ExchangeType = (typeof EXCHANGE_TYPES)[number];

export const LISTING_STATUSES = ['AVAILABLE', 'RESERVED', 'COMPLETED', 'REMOVED'] as const;
export type ListingStatus = (typeof LISTING_STATUSES)[number];

export const REQUEST_STATUSES = ['ACTIVE', 'FULFILLED', 'CANCELED', 'REMOVED'] as const;
export type RequestStatus = (typeof REQUEST_STATUSES)[number];

export const ROLES = ['STUDENT', 'ADMIN'] as const;
export type Role = (typeof ROLES)[number];

/** Public user summary: only id and display name (SDD 5.4.1). */
export interface UserSummary {
	id: Id;
	displayName: string;
}

export interface PublicProfile extends UserSummary {
	joinedAt: IsoDateTime;
	sellerRating: RatingSummary;
	buyerRating: RatingSummary;
	/** True when an administrator has an active ALL restriction on the account. */
	suspended: boolean;
}

export interface RatingSummary {
	average: number | null;
	count: number;
}

export const RESTRICTION_SCOPES = ['POST_CONTENT', 'COMMUNICATE', 'TRANSACT', 'ALL'] as const;
export type RestrictionScope = (typeof RESTRICTION_SCOPES)[number];

export interface UserRestriction {
	id: Id;
	userId: Id;
	scope: RestrictionScope;
	reason: string;
	startsAt: IsoDateTime;
	/** `null` means permanent until lifted. */
	endsAt: IsoDateTime | null;
	createdBy: Id;
	revokedAt: IsoDateTime | null;
	reportId: Id | null;
}

/** The signed-in account as returned to its owner (GET /me). */
export interface CurrentUser extends UserSummary {
	email: string;
	role: Role;
	verifiedAt: IsoDateTime | null;
	joinedAt: IsoDateTime;
	/** Restrictions currently in force. */
	restrictions: UserRestriction[];
}

export interface ListingImage {
	id: Id;
	/** Same-origin URL served by the API (`/api/v1/images/{id}`), signed-in users only. */
	url: string;
	alt: string;
	position: number;
}

export interface Listing {
	id: Id;
	owner: UserSummary;
	title: string;
	category: Category;
	description: string;
	condition: Condition;
	exchangeType: ExchangeType;
	/** KRW. Required for SALE, `null` for GIVEAWAY. */
	price: number | null;
	status: ListingStatus;
	images: ListingImage[];
	createdAt: IsoDateTime;
	updatedAt: IsoDateTime;
	/** Optimistic-concurrency version; also sent as the `ETag` and checked through `If-Match`. */
	version: number;
	/** Set when the owner marked the item completed outside Karketplace (External Completion). */
	completedExternally: boolean;
}

export type RequestCloseReason = 'FULFILLED_BY_OWNER' | 'CANCELED_BY_OWNER' | 'EXPIRED' | 'REMOVED';

/** An Item Request. It never has a transaction. */
export interface ItemRequest {
	id: Id;
	requester: UserSummary;
	/** Optional short title; the description is the required field. */
	title: string | null;
	description: string;
	category: Category | null;
	maxPrice: number | null;
	desiredCondition: Condition | null;
	deadline: IsoDate | null;
	status: RequestStatus;
	closeReason: RequestCloseReason | null;
	createdAt: IsoDateTime;
	updatedAt: IsoDateTime;
}

export type ConversationSubject =
	| { kind: 'LISTING'; listing: ListingSnippet }
	| { kind: 'REQUEST'; request: RequestSnippet };

export interface ListingSnippet {
	id: Id;
	title: string;
	status: ListingStatus;
	price: number | null;
	exchangeType: ExchangeType;
	imageUrl: string | null;
	category: Category;
	ownerId: Id;
}

export interface RequestSnippet {
	id: Id;
	title: string | null;
	description: string;
	status: RequestStatus;
	requesterId: Id;
}

export interface Message {
	id: Id;
	conversationId: Id;
	/** `null` for system events (proposal accepted, completion, …). */
	senderId: Id | null;
	/** Participant who initiated a system notice, when applicable. */
	actorId?: Id | null;
	body: string;
	createdAt: IsoDateTime;
}

export interface ConversationSummary {
	id: Id;
	subject: ConversationSubject;
	counterpart: UserSummary;
	lastMessage: Message | null;
	unreadCount: number;
	updatedAt: IsoDateTime;
	readOnly: boolean;
}

/** Why a conversation does not accept new messages right now. */
export type ConversationLock =
	| 'SUBJECT_INACTIVE'
	| 'RESERVED_FOR_OTHERS'
	| 'SELF_RESTRICTED'
	| 'COUNTERPART_SUSPENDED';

export interface ConversationDetail {
	id: Id;
	subject: ConversationSubject;
	/** Owner of the listing or item request. */
	owner: UserSummary;
	/** The other participant (the student who opened the conversation). */
	counterpart: UserSummary;
	messages: Message[];
	lock: ConversationLock | null;
	/** Most recent transaction for a listing conversation (any status). */
	transaction: TransactionDetail | null;
	/** Whether a new exchange can be proposed from this conversation. */
	canStartExchange: boolean;
}

export type TransactionStatus = 'PROPOSED' | 'AGREED' | 'COMPLETED' | 'CANCELED';
export type ArrangementStatus = 'PROPOSED' | 'ACCEPTED' | 'REJECTED' | 'SUPERSEDED' | 'CANCELED';

export interface ExchangeArrangement {
	id: Id;
	transactionId: Id;
	proposedBy: Id;
	scheduledAt: IsoDateTime;
	/** Private meeting location; returned only to transaction participants. */
	location: string;
	note: string | null;
	status: ArrangementStatus;
	createdAt: IsoDateTime;
	decidedAt: IsoDateTime | null;
}

export interface TransactionDetail {
	id: Id;
	conversationId: Id;
	listing: ListingSnippet;
	/** Provider: the listing owner (seller or giver). */
	provider: UserSummary;
	/** Receiver: buyer or recipient. */
	receiver: UserSummary;
	status: TransactionStatus;
	/** The arrangement currently in force (ACCEPTED), if any. */
	agreed: ExchangeArrangement | null;
	/** A proposal waiting for the other participant, if any. */
	pending: ExchangeArrangement | null;
	history: ExchangeArrangement[];
	providerConfirmedAt: IsoDateTime | null;
	receiverConfirmedAt: IsoDateTime | null;
	/** Whether the current participant can submit a completion confirmation. */
	canConfirmCompletion?: boolean;
	completedAt: IsoDateTime | null;
	canceledAt: IsoDateTime | null;
	/** `null` when the system canceled it (removal, competing reservation, overdue exchange). */
	canceledBy: Id | null;
	createdAt: IsoDateTime;
	version: number;
	reviews: Review[];
}

export interface TransactionSummary {
	id: Id;
	listing: ListingSnippet;
	counterpart: UserSummary;
	myRole: 'PROVIDER' | 'RECEIVER';
	status: TransactionStatus;
	agreedAt: IsoDateTime | null;
	scheduledAt: IsoDateTime | null;
	completedAt: IsoDateTime | null;
	updatedAt: IsoDateTime;
	awaitingMyConfirmation: boolean;
	canReview: boolean;
}

/** The role the reviewee played in the transaction. */
export type ReviewRole = 'SELLER' | 'BUYER';

export interface Review {
	id: Id;
	transactionId: Id;
	reviewer: UserSummary;
	reviewee: UserSummary;
	revieweeRole: ReviewRole;
	rating: number;
	comment: string | null;
	createdAt: IsoDateTime;
	listingTitle: string;
}

export const REPORT_TARGET_TYPES = ['LISTING', 'REQUEST', 'USER'] as const;
export type ReportTargetType = (typeof REPORT_TARGET_TYPES)[number];

export const REPORT_REASONS = [
	'PROHIBITED_ITEM',
	'SCAM_OR_FRAUD',
	'MISLEADING',
	'HARASSMENT',
	'SPAM',
	'UNSAFE_MEETING',
	'OTHER'
] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];

export const REPORT_STATUSES = ['OPEN', 'RESOLVED'] as const;
export type ReportStatus = (typeof REPORT_STATUSES)[number];

export type ModerationActionType =
	| 'REMOVE_LISTING'
	| 'REMOVE_REQUEST'
	| 'RESTRICT_USER'
	| 'LIFT_RESTRICTION'
	| 'NO_ACTION';

export interface ModerationAction {
	id: Id;
	type: ModerationActionType;
	adminId: Id;
	note: string;
	createdAt: IsoDateTime;
	restrictionId: Id | null;
}

export interface ReportTargetPreview {
	type: ReportTargetType;
	id: Id;
	title: string;
	/** Status of the listing or item request, or `null` for a user. */
	status: ListingStatus | RequestStatus | null;
	/** The account that owns the content (or the reported user). */
	owner: UserSummary;
	excerpt: string;
}

export interface Report {
	id: Id;
	reporter: UserSummary;
	target: ReportTargetPreview;
	reason: ReportReason;
	details: string | null;
	status: ReportStatus;
	createdAt: IsoDateTime;
	resolvedAt: IsoDateTime | null;
	resolvedBy: UserSummary | null;
	resolutionNote: string | null;
	actions: ModerationAction[];
	/** Active and past restrictions of the target owner, for context. */
	ownerRestrictions: UserRestriction[];
}

export type NotificationType =
	| 'MESSAGE'
	| 'REQUEST_RESPONSE'
	| 'PROPOSAL'
	| 'ARRANGEMENT_CONFIRMED'
	| 'ARRANGEMENT_CHANGED'
	| 'TRANSACTION_CANCELED'
	| 'COMPLETION_REQUESTED'
	| 'TRANSACTION_COMPLETED'
	| 'REVIEW_RECEIVED'
	| 'REQUEST_EXPIRED'
	| 'CONTENT_REMOVED'
	| 'ACCOUNT_RESTRICTED'
	| 'REPORT_RESOLVED';

/** A Notification in the user's in-app inbox. */
export interface AppNotification {
	id: Id;
	type: NotificationType;
	title: string;
	body: string;
	/** Same-origin app path. Opening it re-checks access. */
	href: string;
	createdAt: IsoDateTime;
	readAt: IsoDateTime | null;
}

export interface NotificationPreferences {
	/** Optional Web Push. V1 stores the choice; delivery is a logging adapter. */
	webPush: boolean;
}

/** Badge counters for the app shell (GET /me/unread-counts). */
export interface UnreadCounts {
	/** Unread notifications in the inbox. */
	notifications: number;
	/** Messages from others newer than the user's read marker, summed over their conversations. */
	messages: number;
}

export const LISTING_SORTS = ['newest', 'priceAsc', 'priceDesc'] as const;
export type ListingSort = (typeof LISTING_SORTS)[number];

export interface ListingQuery {
	q?: string;
	category?: Category;
	condition?: Condition;
	exchangeType?: ExchangeType;
	minPrice?: number;
	maxPrice?: number;
	sort?: ListingSort;
}

export const REQUEST_SORTS = ['newest', 'deadline', 'budgetDesc'] as const;
export type RequestSort = (typeof REQUEST_SORTS)[number];

/** Filters and order for the item request board (`listRequests`). */
export interface RequestQuery {
	q?: string;
	category?: Category;
	desiredCondition?: Condition;
	sort?: RequestSort;
}

export interface MyActivity {
	listings: Listing[];
	requests: ItemRequest[];
	transactions: TransactionSummary[];
}
