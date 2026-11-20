import type { Id, IsoDate, ItemRequest, RequestQuery } from './domain.ts';

export const REQUESTS_PATH = '/requests';
export const REQUEST_TITLE_MAX = 80;
export const REQUEST_DESCRIPTION_MAX = 1000;
export const MESSAGE_MAX = 1000;
export const SERVICE_TIME_ZONE = 'Asia/Seoul';

export type RequestSearch = RequestQuery & { cursor?: string };
export type RequestInput = Pick<
	ItemRequest,
	'title' | 'description' | 'category' | 'maxPrice' | 'desiredCondition' | 'deadline'
>;
export type RequestResponse = { conversationId: Id };
export type RequestCommand = 'fulfill' | 'cancel' | 'remove';

export const requestPath = (id: Id) => `${REQUESTS_PATH}/${encodeURIComponent(id)}` as const;

const dateFormat = new Intl.DateTimeFormat('en-CA', {
	timeZone: SERVICE_TIME_ZONE,
	year: 'numeric',
	month: '2-digit',
	day: '2-digit'
});

/** Calendar day used by the service to accept request deadlines. */
export const serviceToday = (now: Date = new Date()): IsoDate => dateFormat.format(now);
