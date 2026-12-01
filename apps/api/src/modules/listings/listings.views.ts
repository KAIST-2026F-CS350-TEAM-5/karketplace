import type { Listing, ListingImage, ListingSnippet, UserSummary } from '@karketplace/contracts';
import type { ListingRecord } from './listing.repository.js';

export function toListingView(
	record: ListingRecord,
	owner: UserSummary,
	images: readonly ListingImage[]
): Listing {
	return {
		id: record.id,
		owner,
		title: record.title,
		category: record.category,
		description: record.description,
		condition: record.condition,
		exchangeType: record.exchangeType,
		price: record.exchangeType === 'GIVEAWAY' ? null : record.price,
		status: record.status,
		images: [...images].sort((a, b) => a.position - b.position),
		createdAt: record.createdAt.toISOString(),
		updatedAt: record.updatedAt.toISOString(),
		version: record.version,
		completedExternally: record.completedExternally
	};
}

export function toListingSnippet(record: ListingRecord, imageUrl: string | null): ListingSnippet {
	return {
		id: record.id,
		title: record.title,
		status: record.status,
		price: record.exchangeType === 'GIVEAWAY' ? null : record.price,
		exchangeType: record.exchangeType,
		imageUrl,
		category: record.category,
		ownerId: record.ownerId
	};
}
