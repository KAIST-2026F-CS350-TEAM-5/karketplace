import type { ResolvedPathname } from '$app/types';
import {
	CATEGORIES,
	CONDITIONS,
	CURSOR_MAX,
	EXCHANGE_TYPES,
	LISTING_SORTS,
	MAX_PRICE_KRW,
	SEARCH_QUERY_MAX,
	type ListingSearch
} from '@karketplace/contracts';

const choice = <T extends string>(choices: readonly T[], value: string | null) =>
	choices.find((option) => option === value);

function price(value: string | null): number | undefined {
	if (!value || !/^\d+$/.test(value.trim())) return undefined;
	const amount = Number(value);
	return amount <= MAX_PRICE_KRW ? amount : undefined;
}

/** Restore supported filters from a shared URL. The API owns the results and cursor. */
export function parseListingSearch(params: Pick<URLSearchParams, 'get'>): ListingSearch {
	const cursor = params.get('cursor');
	const sort = choice(LISTING_SORTS, params.get('sort'));
	return {
		q: params.get('q')?.trim().slice(0, SEARCH_QUERY_MAX) || undefined,
		category: choice(CATEGORIES, params.get('category')),
		condition: choice(CONDITIONS, params.get('condition')),
		exchangeType: choice(EXCHANGE_TYPES, params.get('exchangeType')),
		minPrice: price(params.get('minPrice')),
		maxPrice: price(params.get('maxPrice')),
		sort: sort === 'newest' ? undefined : sort,
		cursor: cursor && cursor.length <= CURSOR_MAX ? cursor : undefined
	};
}

export function withListingSearch(path: ResolvedPathname, search: ListingSearch): ResolvedPathname {
	const params = new URLSearchParams();
	for (const [key, value] of Object.entries(search)) {
		if (value !== undefined) params.set(key, String(value));
	}
	return params.size ? ((path + '?' + params) as ResolvedPathname) : path;
}
