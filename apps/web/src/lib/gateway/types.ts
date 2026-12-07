import type {
	AppNotification,
	ConversationDetail,
	ConversationSummary,
	CurrentUser,
	EmailInput,
	EvaluationPasswordReset,
	EvaluationRegistration,
	GatewayError,
	Listing,
	ListingInput,
	ListingSearch,
	LoginInput,
	Message,
	MyActivity,
	PageEnvelope,
	ProposalInput,
	PublicProfile,
	RegisterInput,
	Report,
	ReportInput,
	ReportStatus,
	ResetPasswordInput,
	RestrictionInput,
	Result,
	Review,
	ReviewInput,
	TransactionDetail,
	UnreadCounts,
	UploadedImage,
	VerifyEmailInput
} from '@karketplace/contracts';
import type {
	ItemRequest,
	RequestCommand,
	RequestInput,
	RequestResponse,
	RequestSearch
} from '@karketplace/contracts';
import type { RequestOptions } from './transport';

export type { GatewayError, Result } from '@karketplace/contracts';
export type SessionState =
	| { status: 'checking' }
	| { status: 'uncertain'; error: GatewayError }
	| { status: 'anonymous' }
	| { status: 'authenticated'; user: CurrentUser };
export type GatewayRequest = RequestOptions & { auth?: 'public' | 'user' };
export type SendMessageInput = { body: string; clientMessageId: string };
export type ProposalReply = 'accept' | 'reject' | 'withdraw';

/** Client boundary. The API validates accounts and authorizes protected requests. */
export interface KarketplaceGateway {
	readonly session: SessionState;
	readonly principal: number;
	readonly revision: number;
	refreshSession(): Promise<void>;
	register(input: RegisterInput): Promise<Result<EmailInput>>;
	registerEvaluation(input: RegisterInput): Promise<Result<EvaluationRegistration>>;
	verifyEmail(input: VerifyEmailInput): Promise<Result<null>>;
	resendVerification(input: EmailInput): Promise<Result<{ retryAfter: number }>>;
	login(input: LoginInput): Promise<Result<CurrentUser>>;
	logout(): Promise<Result<null>>;
	requestPasswordReset(input: EmailInput): Promise<Result<null>>;
	requestEvaluationPasswordReset(input: EmailInput): Promise<Result<EvaluationPasswordReset>>;
	resetPassword(input: ResetPasswordInput): Promise<Result<null>>;
	searchListings(query: ListingSearch, signal: AbortSignal): Promise<Result<PageEnvelope<Listing>>>;
	getListing(id: string, signal: AbortSignal): Promise<Result<Listing>>;
	uploadListingImage(file: File, signal: AbortSignal): Promise<Result<UploadedImage>>;
	createListing(input: ListingInput): Promise<Result<Listing>>;
	updateListing(id: string, input: ListingInput, version: number): Promise<Result<Listing>>;
	removeListing(id: string): Promise<Result<Listing>>;
	completeListingExternally(id: string): Promise<Result<Listing>>;
	request<T>(options: GatewayRequest): Promise<Result<T>>;
	page<T>(options: GatewayRequest): Promise<Result<PageEnvelope<T>>>;
	empty(options: GatewayRequest): Promise<Result<null>>;
	listRequests(
		search: RequestSearch,
		signal: AbortSignal
	): Promise<Result<PageEnvelope<ItemRequest>>>;
	getRequest(id: string, signal: AbortSignal): Promise<Result<ItemRequest>>;
	createRequest(input: RequestInput): Promise<Result<ItemRequest>>;
	updateRequest(id: string, input: RequestInput): Promise<Result<ItemRequest>>;
	changeRequest(id: string, command: RequestCommand): Promise<Result<ItemRequest>>;
	respondToRequest(id: string, message: string): Promise<Result<RequestResponse>>;
	listConversations(
		cursor: string | undefined,
		signal: AbortSignal
	): Promise<Result<PageEnvelope<ConversationSummary>>>;
	getConversation(id: string, signal: AbortSignal): Promise<Result<ConversationDetail>>;
	openListingConversation(listingId: string): Promise<Result<{ conversationId: string }>>;
	markConversationRead(id: string, signal: AbortSignal): Promise<Result<null>>;
	sendMessage(id: string, input: SendMessageInput): Promise<Result<Message>>;
	proposeExchange(conversationId: string, input: ProposalInput): Promise<Result<TransactionDetail>>;
	replyToProposal(arrangementId: string, reply: ProposalReply): Promise<Result<TransactionDetail>>;
	getTransaction(id: string, signal: AbortSignal): Promise<Result<TransactionDetail>>;
	cancelTransaction(id: string): Promise<Result<TransactionDetail>>;
	confirmTransactionCompletion(id: string): Promise<Result<TransactionDetail>>;
	getMyActivity(signal: AbortSignal): Promise<Result<MyActivity>>;
	createReview(transactionId: string, input: ReviewInput): Promise<Result<Review>>;
	deleteReview(id: string): Promise<Result<null>>;
	getProfile(id: string, signal: AbortSignal): Promise<Result<PublicProfile>>;
	listUserReviews(
		id: string,
		cursor: string | undefined,
		signal: AbortSignal
	): Promise<Result<PageEnvelope<Review>>>;
	listNotifications(
		cursor: string | undefined,
		signal: AbortSignal
	): Promise<Result<PageEnvelope<AppNotification>>>;
	markNotificationRead(id: string): Promise<Result<null>>;
	markAllNotificationsRead(): Promise<Result<null>>;
	getUnreadCounts(signal: AbortSignal): Promise<Result<UnreadCounts>>;
	createReport(input: ReportInput): Promise<Result<{ id: string }>>;
	listReports(
		status: ReportStatus | undefined,
		cursor: string | undefined,
		signal: AbortSignal
	): Promise<Result<PageEnvelope<Report>>>;
	getReport(id: string, signal: AbortSignal): Promise<Result<Report>>;
	moderateRemoveContent(id: string, note: string): Promise<Result<Report>>;
	moderateRestrict(id: string, input: RestrictionInput): Promise<Result<Report>>;
	moderateLiftRestriction(id: string, restrictionId: string, note: string): Promise<Result<Report>>;
	resolveReport(id: string, note: string): Promise<Result<Report>>;
	dispose(): void;
}
