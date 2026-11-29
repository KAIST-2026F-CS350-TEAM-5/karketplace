/**
 * Override a route's success status for one response, e.g. `openListingConversation` answers 201
 * when it created the conversation and 200 when it already existed:
 *
 *   return withStatus(created ? 201 : 200, { conversationId });
 *
 * The `ContractInterceptor` unwraps it. Use it only where the route comment asks for it; contract
 * routes report failures by throwing an `AppError`. The one exception is the health probe, an
 * operational endpoint outside the route table, which answers 503 with its `{ data }` report.
 */
const WITH_STATUS = Symbol('withStatus');

export interface WithStatus<T> {
	readonly [WITH_STATUS]: true;
	readonly status: number;
	readonly value: T;
}

export function withStatus<T>(status: number, value: T): WithStatus<T> {
	return { [WITH_STATUS]: true, status, value };
}

export function isWithStatus(value: unknown): value is WithStatus<unknown> {
	return typeof value === 'object' && value !== null && WITH_STATUS in value;
}
