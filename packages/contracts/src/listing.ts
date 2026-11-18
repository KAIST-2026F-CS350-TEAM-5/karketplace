import type { Id, ListingQuery } from './domain.ts';

export const LISTINGS_PATH = '/listings';
export const SEARCH_QUERY_MAX = 100;
export const MAX_PRICE_KRW = 10_000_000;
export const CURSOR_MAX = 512;

/** Criteria and opaque continuation token accepted by GET /listings. */
export type ListingSearch = ListingQuery & { cursor?: string };

export const listingPath = (id: Id) => `${LISTINGS_PATH}/${encodeURIComponent(id)}` as const;
export const imagePath = (id: Id) => `/images/${encodeURIComponent(id)}` as const;
