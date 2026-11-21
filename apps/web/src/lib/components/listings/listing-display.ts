import type { ExchangeType, Listing, ListingSort } from '@karketplace/contracts';
import { formatWon } from '#lib/components/app/item-labels.ts';
export { CATEGORY_LABELS, CONDITION_LABELS } from '#lib/components/app/item-labels.ts';

export const EXCHANGE_TYPE_LABELS: Record<ExchangeType, string> = {
	SALE: 'Sale',
	GIVEAWAY: 'Giveaway'
};

export const SORT_LABELS: Record<ListingSort, string> = {
	newest: 'Newest',
	priceAsc: 'Lowest price',
	priceDesc: 'Highest price'
};

export function listingPrice({ exchangeType, price }: Pick<Listing, 'exchangeType' | 'price'>) {
	if (exchangeType === 'GIVEAWAY') return 'Free';
	return price === null ? 'Price unavailable' : formatWon(price);
}
