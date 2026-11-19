import type {
	Category,
	Condition,
	ExchangeType,
	Listing,
	ListingSort
} from '@karketplace/contracts';

export const CATEGORY_LABELS: Record<Category, string> = {
	ELECTRONICS: 'Electronics',
	BOOKS: 'Books',
	FURNITURE: 'Furniture',
	STATIONERY: 'Stationery',
	DORM_ESSENTIALS: 'Dorm essentials',
	OTHER: 'Other'
};

export const CONDITION_LABELS: Record<Condition, string> = {
	NEW: 'Unused',
	LIKE_NEW: 'Almost new',
	USED: 'Used'
};

export const EXCHANGE_TYPE_LABELS: Record<ExchangeType, string> = {
	SALE: 'Sale',
	GIVEAWAY: 'Giveaway'
};

export const SORT_LABELS: Record<ListingSort, string> = {
	newest: 'Newest',
	priceAsc: 'Lowest price',
	priceDesc: 'Highest price'
};

const won = new Intl.NumberFormat('en-KR', { style: 'currency', currency: 'KRW' });

export function listingPrice({ exchangeType, price }: Pick<Listing, 'exchangeType' | 'price'>) {
	if (exchangeType === 'GIVEAWAY') return 'Free';
	return price === null ? 'Price unavailable' : won.format(price);
}
