import type {
	CurrentUser,
	EmailInput,
	GatewayError,
	Listing,
	ListingSearch,
	LoginInput,
	PageEnvelope,
	RegisterInput,
	ResetPasswordInput,
	Result,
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

/** Client boundary. The API validates accounts and authorizes protected requests. */
export interface KarketplaceGateway {
	readonly session: SessionState;
	readonly principal: number;
	readonly revision: number;
	refreshSession(): Promise<void>;
	register(input: RegisterInput): Promise<Result<EmailInput>>;
	verifyEmail(input: VerifyEmailInput): Promise<Result<null>>;
	resendVerification(input: EmailInput): Promise<Result<{ retryAfter: number }>>;
	login(input: LoginInput): Promise<Result<CurrentUser>>;
	logout(): Promise<Result<null>>;
	requestPasswordReset(input: EmailInput): Promise<Result<null>>;
	resetPassword(input: ResetPasswordInput): Promise<Result<null>>;
	searchListings(query: ListingSearch, signal: AbortSignal): Promise<Result<PageEnvelope<Listing>>>;
	getListing(id: string, signal: AbortSignal): Promise<Result<Listing>>;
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
	dispose(): void;
}
