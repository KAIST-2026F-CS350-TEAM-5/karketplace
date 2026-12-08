/**
 * Compile-time agreement checks; nothing imports this module and nothing in it runs.
 * A failing check is a type error in `pnpm --filter @karketplace/contracts build`.
 */
import type {
	AUTH_PATHS,
	EmailInput,
	EvaluationPasswordReset,
	LoginInput,
	RegisterInput,
	ResetPasswordInput,
	VerifyEmailInput
} from './auth.ts';
import type {
	ConversationDetail,
	ConversationSummary,
	CurrentUser,
	ItemRequest,
	Listing,
	Message
} from './domain.ts';
import type { SERVER_EVENT_TYPES, ServerEventType } from './events.ts';
import type { IMAGE_UPLOAD_FIELD } from './limits.ts';
import type {
	IMAGE_UPLOAD_PATH,
	LISTINGS_PATH,
	ListingInput,
	ListingSearch,
	UploadedImage,
	externalCompletionPath,
	imagePath,
	listingPath
} from './listing.ts';
import type {
	REQUESTS_PATH,
	RequestCommand,
	RequestInput,
	RequestResponse,
	RequestSearch,
	requestPath
} from './request.ts';
import {
	routeUrl,
	type Route,
	type RouteBodyInput,
	type RouteData,
	type RouteQueryInput,
	type Routes
} from './routes.ts';
import type { PageQuerySchema } from './schemas.ts';

type Assert<T extends true> = T;
type Never<T> = [T] extends [never] ? true : false;
/** `A` can be sent where the route body expects `B`. */
type Sendable<A, B> = [A] extends [B] ? true : false;
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;

/** Every event type of `ServerEventSchema` is listed in `SERVER_EVENT_TYPES`. */
export type EventTypesListed = Assert<
	Never<Exclude<ServerEventType, (typeof SERVER_EVENT_TYPES)[number]>>
>;

/* ------------------------------------------------------------------ the web auth client */

type AuthName = keyof typeof AUTH_PATHS;

/** Each `AUTH_PATHS` key names a route whose path is exactly that value. */
export type AuthPathsAreRoutePaths = Assert<
	Never<
		{
			[K in AuthName]: Same<(typeof AUTH_PATHS)[K], Routes[K]['path']> extends true ? never : K;
		}[AuthName]
	>
>;

/** The inputs the web gateway sends are accepted by the route bodies. */
export type AuthBodiesAcceptGatewayInputs = [
	Assert<Sendable<RegisterInput, RouteBodyInput<Routes['register']>>>,
	Assert<Sendable<VerifyEmailInput, RouteBodyInput<Routes['verifyEmail']>>>,
	Assert<Sendable<EmailInput, RouteBodyInput<Routes['resendVerification']>>>,
	Assert<Sendable<LoginInput, RouteBodyInput<Routes['login']>>>,
	Assert<Sendable<EmailInput, RouteBodyInput<Routes['requestPasswordReset']>>>,
	Assert<Sendable<EmailInput, RouteBodyInput<Routes['requestEvaluationPasswordReset']>>>,
	Assert<Sendable<ResetPasswordInput, RouteBodyInput<Routes['resetPassword']>>>
];

/** The data each route answers is what the web gateway reads from it. */
export type AuthResponsesMatchGateway = [
	Assert<Same<RouteData<Routes['register']>, EmailInput>>,
	Assert<Same<RouteData<Routes['verifyEmail']>, null>>,
	Assert<Same<RouteData<Routes['resendVerification']>, { retryAfter: number }>>,
	Assert<Same<RouteData<Routes['login']>, CurrentUser>>,
	Assert<Same<RouteData<Routes['logout']>, null>>,
	Assert<Same<RouteData<Routes['requestPasswordReset']>, null>>,
	Assert<Same<RouteData<Routes['requestEvaluationPasswordReset']>, EvaluationPasswordReset>>,
	Assert<Same<RouteData<Routes['resetPassword']>, null>>,
	Assert<Same<RouteData<Routes['getMe']>, CurrentUser>>
];

/* ------------------------------------------------------------------ the web listing client */

/** A route template with each `:param` replaced by the string a path helper puts there. */
type PathOf<P extends string> = P extends `${infer Head}:${string}/${infer Rest}`
	? `${Head}${string}/${PathOf<Rest>}`
	: P extends `${infer Head}:${string}`
		? `${Head}${string}`
		: P;

/**
 * The paths, methods and upload field `listing.ts` and the web gateway use are those of the
 * routes they call.
 */
export type ListingPathsAreRoutePaths = [
	Assert<Same<typeof LISTINGS_PATH, Routes['searchListings']['path']>>,
	Assert<Same<typeof LISTINGS_PATH, Routes['createListing']['path']>>,
	Assert<Same<typeof IMAGE_UPLOAD_PATH, Routes['uploadImage']['path']>>,
	Assert<Same<ReturnType<typeof listingPath>, PathOf<Routes['getListing']['path']>>>,
	Assert<Same<ReturnType<typeof listingPath>, PathOf<Routes['updateListing']['path']>>>,
	Assert<Same<ReturnType<typeof listingPath>, PathOf<Routes['removeListing']['path']>>>,
	Assert<
		Same<
			ReturnType<typeof externalCompletionPath>,
			PathOf<Routes['completeListingExternally']['path']>
		>
	>,
	Assert<Same<ReturnType<typeof imagePath>, PathOf<Routes['getImage']['path']>>>,
	Assert<Same<Routes['uploadImage']['multipart'], typeof IMAGE_UPLOAD_FIELD>>,
	Assert<Same<Routes['searchListings']['method'], 'GET'>>,
	Assert<Same<Routes['getListing']['method'], 'GET'>>,
	Assert<Same<Routes['uploadImage']['method'], 'POST'>>,
	Assert<Same<Routes['createListing']['method'], 'POST'>>,
	Assert<Same<Routes['updateListing']['method'], 'PATCH'>>,
	Assert<Same<Routes['updateListing']['ifMatch'], true>>,
	Assert<Same<Routes['removeListing']['method'], 'DELETE'>>,
	Assert<Same<Routes['completeListingExternally']['method'], 'POST'>>
];

/** The listing input and search the web gateway sends are accepted by the route schemas. */
export type ListingRequestsAcceptGatewayInputs = [
	Assert<Sendable<ListingInput, RouteBodyInput<Routes['createListing']>>>,
	Assert<Sendable<ListingInput, RouteBodyInput<Routes['updateListing']>>>,
	Assert<Sendable<ListingSearch, RouteQueryInput<Routes['searchListings']>>>
];

/** The data each listing route answers is what the web gateway reads from it. */
export type ListingResponsesMatchGateway = [
	Assert<Same<Routes['searchListings']['response'], 'page'>>,
	Assert<Same<RouteData<Routes['searchListings']>, Listing>>,
	Assert<Same<RouteData<Routes['getListing']>, Listing>>,
	Assert<Same<RouteData<Routes['createListing']>, Listing>>,
	Assert<Same<RouteData<Routes['updateListing']>, Listing>>,
	Assert<Same<RouteData<Routes['removeListing']>, Listing>>,
	Assert<Same<RouteData<Routes['completeListingExternally']>, Listing>>,
	Assert<Same<RouteData<Routes['uploadImage']>, UploadedImage>>
];

/* ------------------------------------------------------------------ the web request client */

/** The commands that are a POST at `<requestPath(id)>/<command>`: all but `remove`. */
type PostedRequestCommand = Exclude<RequestCommand, 'remove'>;

/**
 * The request routes are at the paths `request.ts` builds and follow the convention the web
 * gateway's `changeRequest(id, command)` is written to: each `RequestCommand` but `remove` is the
 * route `<command>Request`, a POST at `<requestPath(id)>/<command>`, and `remove` is
 * `removeRequest`, a DELETE at `requestPath(id)`. These rows check the route table's side only;
 * which method and path the gateway sends at run time is its own code.
 */
export type ItemRequestPathsAreRoutePaths = [
	Assert<Same<typeof REQUESTS_PATH, Routes['listRequests']['path']>>,
	Assert<Same<typeof REQUESTS_PATH, Routes['createRequest']['path']>>,
	Assert<Same<ReturnType<typeof requestPath>, PathOf<Routes['getRequest']['path']>>>,
	Assert<Same<ReturnType<typeof requestPath>, PathOf<Routes['updateRequest']['path']>>>,
	Assert<Same<ReturnType<typeof requestPath>, PathOf<Routes['removeRequest']['path']>>>,
	Assert<
		Never<
			{
				[C in PostedRequestCommand]: [
					Same<`${ReturnType<typeof requestPath>}/${C}`, PathOf<Routes[`${C}Request`]['path']>>,
					Same<Routes[`${C}Request`]['method'], 'POST'>
				] extends [true, true]
					? never
					: C;
			}[PostedRequestCommand]
		>
	>,
	Assert<Same<Routes['listRequests']['method'], 'GET'>>,
	Assert<Same<Routes['getRequest']['method'], 'GET'>>,
	Assert<Same<Routes['createRequest']['method'], 'POST'>>,
	Assert<Same<Routes['updateRequest']['method'], 'PATCH'>>,
	Assert<Same<Routes['removeRequest']['method'], 'DELETE'>>
];

/** The request input and board search the web gateway sends are accepted by the route schemas. */
export type ItemRequestRoutesAcceptGatewayInputs = [
	Assert<Sendable<RequestInput, RouteBodyInput<Routes['createRequest']>>>,
	Assert<Sendable<RequestInput, RouteBodyInput<Routes['updateRequest']>>>,
	Assert<Sendable<RequestSearch, RouteQueryInput<Routes['listRequests']>>>
];

/** The data each request route answers is what the web gateway reads from it. */
export type ItemRequestResponsesMatchGateway = [
	Assert<Same<Routes['listRequests']['response'], 'page'>>,
	Assert<Same<RouteData<Routes['listRequests']>, ItemRequest>>,
	Assert<Same<RouteData<Routes['getRequest']>, ItemRequest>>,
	Assert<Same<RouteData<Routes['createRequest']>, ItemRequest>>,
	Assert<Same<RouteData<Routes['updateRequest']>, ItemRequest>>,
	Assert<Same<RouteData<Routes['fulfillRequest']>, ItemRequest>>,
	Assert<Same<RouteData<Routes['cancelRequest']>, ItemRequest>>,
	Assert<Same<RouteData<Routes['removeRequest']>, ItemRequest>>
];

/* ------------------------------------------------------------------ conversations */

export type ConversationWireContract = [
	Assert<Same<RouteData<Routes['listConversations']>, ConversationSummary>>,
	Assert<Same<RouteData<Routes['getConversation']>, ConversationDetail>>,
	Assert<Same<RouteData<Routes['openListingConversation']>, RequestResponse>>,
	Assert<Same<RouteData<Routes['respondToRequest']>, RequestResponse>>,
	Assert<Same<RouteData<Routes['sendMessage']>, Message>>,
	Assert<Sendable<{ body: string }, RouteBodyInput<Routes['sendMessage']>>>,
	Assert<Sendable<{ message: string }, RouteBodyInput<Routes['respondToRequest']>>>
];

/* ------------------------------------------------------------------ routeUrl queries */

/** A list route with a query schema. */
type ListSample = Route<{
	readonly method: 'GET';
	readonly path: '/samples';
	readonly auth: 'user';
	readonly status: 200;
	readonly response: 'page';
	readonly query: typeof PageQuerySchema;
	readonly errors: readonly [];
}>;

/** A route without a query schema. */
type PlainSample = Route<{
	readonly method: 'GET';
	readonly path: '/samples/:id';
	readonly auth: 'user';
	readonly status: 200;
	readonly response: 'data';
	readonly errors: readonly [];
}>;

/**
 * `routeUrl` takes the input of the route's query schema and nothing else. Never called: each
 * line is checked the way a caller would write it.
 */
export function routeUrlCallSites(
	list: ListSample,
	plain: PlainSample,
	typed: RouteQueryInput<ListSample>,
	untyped: Readonly<Record<string, unknown>>
): void {
	routeUrl(list, {});
	routeUrl(list, {}, { limit: 20, cursor: 'next' });
	routeUrl(list, {}, { limit: '20' });
	routeUrl(list, {}, typed);
	routeUrl(plain, { id: 'a' });

	const misspelled = { limt: 20 };
	const extra = { limit: 20, ownerId: 'someone-else' };
	// @ts-expect-error a misspelled filter is refused
	routeUrl(list, {}, { limt: 20 });
	// @ts-expect-error a misspelled filter is refused when it comes from a variable too
	routeUrl(list, {}, misspelled);
	// @ts-expect-error a field the schema does not read is refused
	routeUrl(list, {}, extra);
	// @ts-expect-error a wrong value type is refused
	routeUrl(list, {}, { limit: true });
	// @ts-expect-error an untyped record is not a query
	routeUrl(list, {}, untyped);
	// @ts-expect-error a route without a query schema takes no query
	routeUrl(plain, { id: 'a' }, { limit: 20 });
	// @ts-expect-error a route without a query schema takes no untyped record either
	routeUrl(plain, { id: 'a' }, untyped);
	// @ts-expect-error a path parameter of the template is required
	routeUrl(plain, {});
}
