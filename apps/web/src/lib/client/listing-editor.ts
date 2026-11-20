import {
	CATEGORIES,
	CONDITIONS,
	EXCHANGE_TYPES,
	LISTING_DESCRIPTION_MAX,
	LISTING_TITLE_MAX,
	MAX_PRICE_KRW,
	MIN_LISTING_IMAGES,
	type CurrentUser,
	type ListingInput,
	type ListingStatus,
	type Result
} from '@karketplace/contracts';

export type EditorPhoto = { key: string; alt: string } & (
	| { id: string; file?: never; preview?: never; error?: never }
	| { id?: never; file: File; preview: string; error?: string }
);

export const isListingEditable = (status: ListingStatus) =>
	status === 'AVAILABLE' || status === 'RESERVED';

export const postingRestriction = (user: CurrentUser | undefined) =>
	user?.restrictions.find(({ scope }) => scope === 'POST_CONTENT' || scope === 'ALL');

export function readListingFields(
	form: FormData,
	photoCount: number
): Result<Omit<ListingInput, 'images'>> {
	function text(name: string) {
		const value = form.get(name);
		return typeof value === 'string' ? value.trim() : '';
	}

	const title = text('title');
	const description = text('description');
	const category = CATEGORIES.find((value) => value === text('category'));
	const condition = CONDITIONS.find((value) => value === text('condition'));
	const exchangeType = EXCHANGE_TYPES.find((value) => value === text('exchangeType'));
	const priceText = text('price');
	const price = exchangeType === 'SALE' && /^\d+$/.test(priceText) ? Number(priceText) : null;
	const fieldErrors: Record<string, string> = {};
	if (!title) fieldErrors.title = 'Add a title.';
	else if (title.length > LISTING_TITLE_MAX)
		fieldErrors.title = 'Use up to ' + LISTING_TITLE_MAX + ' characters.';
	if (!description) fieldErrors.description = 'Describe the item.';
	else if (description.length > LISTING_DESCRIPTION_MAX)
		fieldErrors.description =
			'Use up to ' + LISTING_DESCRIPTION_MAX.toLocaleString('en-KR') + ' characters.';
	if (!category) fieldErrors.category = 'Choose a category.';
	if (!condition) fieldErrors.condition = 'Choose a condition.';
	if (!exchangeType) fieldErrors.exchangeType = 'Choose Sale or Giveaway.';
	if (exchangeType === 'SALE' && (price === null || price < 1 || price > MAX_PRICE_KRW))
		fieldErrors.price =
			'Enter a whole-won price from ₩1 to ₩' + MAX_PRICE_KRW.toLocaleString('en-KR') + '.';
	if (photoCount < MIN_LISTING_IMAGES) fieldErrors.images = 'Add at least one photo.';

	if (!category || !condition || !exchangeType || Object.keys(fieldErrors).length) {
		return {
			ok: false,
			error: { code: 'VALIDATION', message: 'Check the highlighted fields.', fieldErrors }
		};
	}
	return { ok: true, data: { title, description, category, condition, exchangeType, price } };
}
