import {
	AUTH_PATHS,
	IMAGE_UPLOAD_FIELD,
	IMAGE_UPLOAD_PATH,
	LISTINGS_PATH,
	ROLES,
	buildPath,
	externalCompletionPath,
	listingPath,
	routes,
	type ConversationDetail,
	type ConversationSummary,
	type CurrentUser,
	type EmailInput,
	type EvaluationPasswordReset,
	type EvaluationRegistration,
	type Listing,
	type ListingInput,
	type ListingSearch,
	type LoginInput,
	type Message,
	type PageEnvelope,
	type ProposalInput,
	type RegisterInput,
	type ReportInput,
	type ReportStatus,
	type ResetPasswordInput,
	type RestrictionInput,
	type Result,
	type ReviewInput,
	type RouteData,
	type RouteResult,
	type UploadedImage,
	type VerifyEmailInput
} from '@karketplace/contracts';
import {
	REQUESTS_PATH,
	requestPath,
	type ItemRequest,
	type RequestCommand,
	type RequestInput,
	type RequestResponse,
	type RequestSearch
} from '@karketplace/contracts';
import { Transport, failure, type RequestOptions } from './transport';
import type {
	GatewayRequest,
	KarketplaceGateway,
	ProposalReply,
	SendMessageInput,
	SessionState
} from './types';

const CONVERSATIONS_PATH = '/conversations';
const conversationPath = (id: string) => `${CONVERSATIONS_PATH}/${encodeURIComponent(id)}` as const;
const proposalReplies = {
	accept: routes.acceptProposal,
	reject: routes.rejectProposal,
	withdraw: routes.withdrawProposal
} as const;

export class HttpGateway implements KarketplaceGateway {
	#session: SessionState = $state.raw({ status: 'checking' });
	#principal = $state(0);
	#revision = $state(0);
	#disposed = false;
	#transport: Transport;
	#hydrated = false;
	#sessionCheck: AbortController | undefined;
	#changingSession = false;
	#checkQueued = false;
	#channel: BroadcastChannel | undefined;
	#onVisible = () => {
		if (document.visibilityState === 'visible' && !this.#sessionCheck) {
			void this.#checkSession(true);
		}
	};

	constructor(options: ConstructorParameters<typeof Transport>[0] = {}) {
		this.#transport = new Transport(options);
	}
	get session() {
		return this.#session;
	}
	get principal() {
		return this.#principal;
	}
	get revision() {
		return this.#revision;
	}

	/** Switching session views retires queries and responses from the previous generation. */
	protected replaceSession(session: SessionState): void {
		this.#principal++;
		this.#session = session;
		this.#revision++;
	}

	hydrate(scope: string): void {
		if (this.#hydrated || this.#disposed || typeof window === 'undefined') return;
		this.#hydrated = true;
		if (typeof BroadcastChannel === 'function') {
			this.#channel = new BroadcastChannel(`karketplace.session:${scope}`);
			this.#channel.onmessage = () => void this.refreshSession();
		}
		document.addEventListener('visibilitychange', this.#onVisible);
		window.addEventListener('online', this.#onVisible);
		void this.refreshSession();
	}

	async refreshSession(): Promise<void> {
		await this.#checkSession(false);
	}

	async #checkSession(keepCurrentUser: boolean): Promise<void> {
		if (!this.#hydrated || this.#disposed) return;
		const current =
			keepCurrentUser && this.session.status === 'authenticated' ? this.session.user : null;
		if (!current && this.session.status !== 'checking') this.replaceSession({ status: 'checking' });
		if (this.#changingSession) {
			this.#checkQueued = true;
			return;
		}
		this.#sessionCheck?.abort();
		const check = new AbortController();
		this.#sessionCheck = check;
		const result = await this.#currentUser({ path: AUTH_PATHS.getMe, signal: check.signal });
		if (this.#sessionCheck !== check || this.#disposed) return;
		this.#sessionCheck = undefined;
		if (result.ok && current?.id === result.data.id && current.role === result.data.role) {
			// Checking an unchanged account on focus must not discard its in-progress editor.
			this.#session = { status: 'authenticated', user: result.data };
		} else if (result.ok) this.replaceSession({ status: 'authenticated', user: result.data });
		else if (result.error.code === 'UNAUTHENTICATED') this.replaceSession({ status: 'anonymous' });
		else this.replaceSession({ status: 'uncertain', error: result.error });
	}

	register(input: RegisterInput) {
		return this.#transport.request<EmailInput>({
			path: AUTH_PATHS.register,
			method: 'POST',
			body: input
		});
	}

	registerEvaluation(input: RegisterInput) {
		const route = routes.registerEvaluation;
		return this.#transport.request<EvaluationRegistration>({
			path: route.path,
			method: route.method,
			body: input
		});
	}

	verifyEmail(input: VerifyEmailInput) {
		return this.#postEmpty(AUTH_PATHS.verifyEmail, input);
	}

	resendVerification(input: EmailInput) {
		return this.#transport.request<{ retryAfter: number }>({
			path: AUTH_PATHS.resendVerification,
			method: 'POST',
			body: input
		});
	}

	login(input: LoginInput): Promise<Result<CurrentUser>> {
		return this.#changeSession(
			() => this.#currentUser({ path: AUTH_PATHS.login, method: 'POST', body: input }),
			(user) => ({ status: 'authenticated', user })
		);
	}

	logout(): Promise<Result<null>> {
		return this.#changeSession(
			async () => {
				const result = await this.#postEmpty(AUTH_PATHS.logout);
				return !result.ok && result.error.code === 'UNAUTHENTICATED'
					? { ok: true, data: null }
					: result;
			},
			() => ({ status: 'anonymous' })
		);
	}

	requestPasswordReset(input: EmailInput) {
		return this.#postEmpty(AUTH_PATHS.requestPasswordReset, input);
	}

	requestEvaluationPasswordReset(input: EmailInput) {
		const route = routes.requestEvaluationPasswordReset;
		return this.#transport.request<EvaluationPasswordReset>({
			path: route.path,
			method: route.method,
			body: input
		});
	}

	resetPassword(input: ResetPasswordInput) {
		// Reset revokes the target account's sessions. Recheck which cookie is active in this tab.
		return this.#changeSession(
			() => this.#postEmpty(AUTH_PATHS.resetPassword, input),
			() => null
		);
	}

	#postEmpty(path: RequestOptions['path'], body?: unknown) {
		return this.#transport.empty({ path, method: 'POST', body });
	}

	searchListings(query: ListingSearch, signal: AbortSignal) {
		return this.page<Listing>({ path: LISTINGS_PATH, query: { ...query }, signal });
	}

	getListing(id: string, signal: AbortSignal) {
		return this.request<Listing>({ path: listingPath(id), signal });
	}

	uploadListingImage(file: File, signal: AbortSignal) {
		const body = new FormData();
		body.set(IMAGE_UPLOAD_FIELD, file);
		const options = { path: IMAGE_UPLOAD_PATH, method: 'POST', body, signal } as const;
		// An unattached upload hasn't changed any listing reads.
		return this.#run(options, () => this.#transport.request<UploadedImage>(options), false);
	}

	createListing(input: ListingInput) {
		return this.request<Listing>({ path: LISTINGS_PATH, method: 'POST', body: input });
	}

	updateListing(id: string, input: ListingInput, version: number) {
		return this.request<Listing>({ path: listingPath(id), method: 'PATCH', body: input, version });
	}

	removeListing(id: string) {
		return this.request<Listing>({ path: listingPath(id), method: 'DELETE' });
	}

	completeListingExternally(id: string) {
		return this.request<Listing>({ path: externalCompletionPath(id), method: 'POST' });
	}

	async #currentUser(options: RequestOptions): Promise<Result<CurrentUser>> {
		const result = await this.#transport.request<CurrentUser | null>(options);
		if (!result.ok) return result;
		const user = result.data;
		if (
			!user ||
			typeof user.id !== 'string' ||
			!user.id ||
			typeof user.displayName !== 'string' ||
			typeof user.email !== 'string' ||
			!ROLES.includes(user.role) ||
			!Array.isArray(user.restrictions) ||
			typeof user.joinedAt !== 'string' ||
			!(typeof user.verifiedAt === 'string' || user.verifiedAt === null)
		) {
			return failure('UNKNOWN', 'The server returned an unexpected session. Try again.');
		}
		return { ok: true, data: user };
	}

	/** Cookie-changing actions bypass the feature mutation cache and serialize within this tab. */
	async #changeSession<T>(
		send: () => Promise<Result<T>>,
		next: (data: T) => SessionState | null
	): Promise<Result<T>> {
		if (this.#disposed || this.#changingSession) {
			return failure('CONFLICT', 'An account request is already in progress. Try again.');
		}
		this.#changingSession = true;
		this.#sessionCheck?.abort();
		this.#sessionCheck = undefined;
		try {
			const result = await send();
			if (this.#disposed) return failure('CONFLICT');
			if (result.ok) {
				const confirmed = next(result.data);
				if (confirmed) this.replaceSession(confirmed);
				else this.#checkQueued = true;
				// The cookie stays in the browser. Other tabs receive only a recheck signal.
				this.#channel?.postMessage('changed');
			}
			return result;
		} finally {
			this.#changingSession = false;
			const recheck = this.#checkQueued || this.session.status === 'checking';
			this.#checkQueued = false;
			if (recheck) void this.refreshSession();
		}
	}

	request<T>(options: GatewayRequest): Promise<Result<T>> {
		return this.#run(options, () => this.#transport.request<T>(options));
	}
	page<T>(options: GatewayRequest): Promise<Result<PageEnvelope<T>>> {
		return this.#run(options, () => this.#transport.page<T>(options));
	}
	empty(options: GatewayRequest): Promise<Result<null>> {
		return this.#run(options, () => this.#transport.empty(options));
	}

	async #run<T>(
		options: GatewayRequest,
		send: () => Promise<Result<T>>,
		invalidate = true
	): Promise<Result<T>> {
		if (this.#disposed) return failure('CONFLICT');
		if (options.auth !== 'public' && this.session.status !== 'authenticated')
			return failure('UNAUTHENTICATED');
		const principal = this.principal;
		const result = await send();
		if (principal !== this.principal || this.#disposed)
			return failure('CONFLICT', 'Your account changed. Review this screen and try again.');
		if (!result.ok && result.error.code === 'UNAUTHENTICATED' && options.auth !== 'public')
			this.replaceSession({ status: 'anonymous' });
		if (result.ok && invalidate && options.method && options.method !== 'GET') this.#revision++;
		return result;
	}

	dispose() {
		this.#disposed = true;
		this.#sessionCheck?.abort();
		this.#channel?.close();
		this.#channel = undefined;
		if (this.#hydrated) {
			document.removeEventListener('visibilitychange', this.#onVisible);
			window.removeEventListener('online', this.#onVisible);
		}
	}

	listRequests(query: RequestSearch, signal: AbortSignal) {
		return this.page<ItemRequest>({ path: REQUESTS_PATH, query: { ...query }, signal });
	}

	getRequest(id: string, signal: AbortSignal) {
		return this.request<ItemRequest>({ path: requestPath(id), signal });
	}

	createRequest(input: RequestInput) {
		return this.request<ItemRequest>({ path: REQUESTS_PATH, method: 'POST', body: input });
	}

	updateRequest(id: string, input: RequestInput) {
		return this.request<ItemRequest>({ path: requestPath(id), method: 'PATCH', body: input });
	}

	changeRequest(id: string, command: RequestCommand) {
		const path = requestPath(id);
		return this.request<ItemRequest>(
			command === 'remove'
				? { path, method: 'DELETE' }
				: { path: `${path}/${command}`, method: 'POST' }
		);
	}

	respondToRequest(id: string, message: string) {
		return this.request<RequestResponse>({
			path: `${requestPath(id)}/responses`,
			method: 'POST',
			body: { message }
		});
	}

	listConversations(cursor: string | undefined, signal: AbortSignal) {
		return this.page<ConversationSummary>({ path: CONVERSATIONS_PATH, query: { cursor }, signal });
	}

	getConversation(id: string, signal: AbortSignal) {
		return this.request<ConversationDetail>({ path: conversationPath(id), signal });
	}

	openListingConversation(listingId: string) {
		return this.request<{ conversationId: string }>({
			path: CONVERSATIONS_PATH,
			method: 'POST',
			body: { listingId }
		});
	}

	markConversationRead(id: string, signal: AbortSignal) {
		const options = { path: `${conversationPath(id)}/read`, method: 'PUT', signal } as const;
		return this.#run(options, () => this.#transport.empty(options), false);
	}

	sendMessage(id: string, input: SendMessageInput) {
		return this.request<Message>({
			path: `${conversationPath(id)}/messages`,
			method: 'POST',
			body: input
		});
	}

	proposeExchange(conversationId: string, input: ProposalInput) {
		const route = routes.proposeExchange;
		return this.request<RouteResult<typeof route>>({
			path: buildPath(route, { id: conversationId }),
			method: route.method,
			body: input
		});
	}

	replyToProposal(arrangementId: string, reply: ProposalReply) {
		const route = proposalReplies[reply];
		return this.request<RouteResult<typeof route>>({
			path: buildPath(route, { id: arrangementId }),
			method: route.method
		});
	}

	getTransaction(id: string, signal: AbortSignal) {
		const route = routes.getTransaction;
		return this.request<RouteResult<typeof route>>({ path: buildPath(route, { id }), signal });
	}

	cancelTransaction(id: string) {
		const route = routes.cancelTransaction;
		return this.request<RouteResult<typeof route>>({
			path: buildPath(route, { id }),
			method: route.method
		});
	}

	confirmTransactionCompletion(id: string) {
		const route = routes.confirmTransactionCompletion;
		return this.request<RouteResult<typeof route>>({
			path: buildPath(route, { id }),
			method: route.method
		});
	}

	getMyActivity(signal: AbortSignal) {
		const route = routes.getMyActivity;
		return this.request<RouteResult<typeof route>>({ path: route.path, signal });
	}

	createReview(id: string, input: ReviewInput) {
		const route = routes.createReview;
		return this.request<RouteResult<typeof route>>({
			path: buildPath(route, { id }),
			method: route.method,
			body: input
		});
	}

	deleteReview(id: string) {
		const route = routes.deleteReview;
		return this.empty({ path: buildPath(route, { id }), method: route.method });
	}

	getProfile(id: string, signal: AbortSignal) {
		const route = routes.getProfile;
		return this.request<RouteResult<typeof route>>({ path: buildPath(route, { id }), signal });
	}

	listUserReviews(id: string, cursor: string | undefined, signal: AbortSignal) {
		const route = routes.listUserReviews;
		return this.page<RouteData<typeof route>>({
			path: buildPath(route, { id }),
			query: { cursor },
			signal
		});
	}

	listNotifications(cursor: string | undefined, signal: AbortSignal) {
		const route = routes.listNotifications;
		return this.page<RouteData<typeof route>>({ path: route.path, query: { cursor }, signal });
	}

	markNotificationRead(id: string) {
		const route = routes.markNotificationRead;
		return this.empty({ path: buildPath(route, { id }), method: route.method });
	}

	markAllNotificationsRead() {
		const route = routes.markAllNotificationsRead;
		return this.empty({ path: route.path, method: route.method });
	}

	getUnreadCounts(signal: AbortSignal) {
		const route = routes.getUnreadCounts;
		return this.request<RouteResult<typeof route>>({ path: route.path, signal });
	}

	createReport(input: ReportInput) {
		const route = routes.createReport;
		return this.request<RouteResult<typeof route>>({
			path: route.path,
			method: route.method,
			body: input
		});
	}

	listReports(status: ReportStatus | undefined, cursor: string | undefined, signal: AbortSignal) {
		const route = routes.listReports;
		return this.page<RouteData<typeof route>>({
			path: route.path,
			query: { status, cursor },
			signal
		});
	}

	getReport(id: string, signal: AbortSignal) {
		const route = routes.getReport;
		return this.request<RouteResult<typeof route>>({ path: buildPath(route, { id }), signal });
	}

	moderateRemoveContent(id: string, note: string) {
		const route = routes.moderateRemoveContent;
		return this.request<RouteResult<typeof route>>({
			path: buildPath(route, { id }),
			method: route.method,
			body: { note }
		});
	}

	moderateRestrict(id: string, input: RestrictionInput) {
		const route = routes.moderateRestrict;
		return this.request<RouteResult<typeof route>>({
			path: buildPath(route, { id }),
			method: route.method,
			body: input
		});
	}

	moderateLiftRestriction(reportId: string, restrictionId: string, note: string) {
		const route = routes.moderateLiftRestriction;
		return this.request<RouteResult<typeof route>>({
			path: buildPath(route, { reportId, restrictionId }),
			method: route.method,
			body: { note }
		});
	}

	resolveReport(id: string, note: string) {
		const route = routes.resolveReport;
		return this.request<RouteResult<typeof route>>({
			path: buildPath(route, { id }),
			method: route.method,
			body: { note }
		});
	}
}
