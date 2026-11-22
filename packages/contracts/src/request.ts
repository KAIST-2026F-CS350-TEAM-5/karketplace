import type { Id, ItemRequest, RequestQuery } from './domain.ts';

export const REQUESTS_PATH = '/requests';

export type RequestSearch = RequestQuery & { cursor?: string };
export type RequestInput = Pick<
	ItemRequest,
	'title' | 'description' | 'category' | 'maxPrice' | 'desiredCondition' | 'deadline'
>;
export type RequestResponse = { conversationId: Id };
export type RequestCommand = 'fulfill' | 'cancel' | 'remove';

export const requestPath = (id: Id) => `${REQUESTS_PATH}/${encodeURIComponent(id)}` as const;
