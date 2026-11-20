import type {
	Category,
	Condition,
	ExchangeType,
	Id,
	ListingImage,
	ListingQuery
} from './domain.ts';

export const LISTINGS_PATH = '/listings';
export const IMAGE_UPLOAD_PATH = '/uploads/images';
export const IMAGE_UPLOAD_FIELD = 'file';
export const ACCEPTED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
export const MIN_LISTING_IMAGES = 1;
export const MAX_LISTING_IMAGES = 7;
export const IMAGE_ALT_MAX = 200;
export const LISTING_TITLE_MAX = 80;
export const LISTING_DESCRIPTION_MAX = 2000;
export const SEARCH_QUERY_MAX = 100;
export const MAX_PRICE_KRW = 10_000_000;
export const CURSOR_MAX = 512;

/** Criteria and opaque continuation token accepted by GET /listings. */
export type ListingSearch = ListingQuery & { cursor?: string };

export type UploadedImage = Pick<ListingImage, 'id' | 'url'>;
export type ListingImageRef = Pick<ListingImage, 'id' | 'alt'>;

/** Both create and update send all editable fields. Photos are attached in array order. */
export interface ListingInput {
	title: string;
	category: Category;
	description: string;
	condition: Condition;
	exchangeType: ExchangeType;
	price: number | null;
	images: ListingImageRef[];
}

export const listingPath = (id: Id) => `${LISTINGS_PATH}/${encodeURIComponent(id)}` as const;
export const imagePath = (id: Id) => `/images/${encodeURIComponent(id)}` as const;
export const externalCompletionPath = (id: Id) => `${listingPath(id)}/complete-external` as const;
