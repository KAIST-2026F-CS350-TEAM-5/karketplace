import type { Category, Condition } from '@karketplace/contracts';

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

const won = new Intl.NumberFormat('en-KR', { style: 'currency', currency: 'KRW' });
export const formatWon = (price: number) => won.format(price);
