/**
 * Repository port for listings. Records are the generated Prisma `Listing` rows. Every update is
 * conditional on the version the caller read and bumps it by one, so a concurrent change makes the
 * update return `null` instead of overwriting it.
 */
import type {
	Category,
	Condition,
	ExchangeType,
	ListingSort,
	ListingStatus
} from '@karketplace/contracts';
import type { Page } from '../../common/persistence/pagination.js';
import type { Listing } from '../../generated/prisma/client.js';

export type ListingRecord = Listing;

export interface ListingContent {
	title: string;
	category: Category;
	description: string;
	condition: Condition;
	exchangeType: ExchangeType;
	price: number | null;
	/** `price ?? 0` (see `sortPriceOf`). */
	sortPrice: number;
}

export interface NewListing extends ListingContent {
	ownerId: string;
}

/** Fields a write may change besides content; `version` and `updatedAt` are always bumped. */
export interface ListingStateChange {
	status?: ListingStatus;
	completedExternally?: boolean;
	completedAt?: Date | null;
	removedAt?: Date | null;
}

export interface ListingSearch {
	statuses: readonly ListingStatus[];
	q?: string;
	category?: Category;
	condition?: Condition;
	exchangeType?: ExchangeType;
	/** Inclusive, on `sortPrice` (a giveaway is 0). */
	minPrice?: number;
	maxPrice?: number;
	sort: ListingSort;
	limit: number;
	cursor?: string;
}

export abstract class ListingRepository {
	abstract findById(id: string): Promise<ListingRecord | null>;
	abstract findManyByIds(ids: readonly string[]): Promise<ListingRecord[]>;
	abstract findByOwner(ownerId: string): Promise<ListingRecord[]>;
	/** One keyset page; throws VALIDATION for a cursor that does not fit the sort. */
	abstract search(query: ListingSearch): Promise<Page<ListingRecord>>;
	abstract create(input: NewListing): Promise<ListingRecord>;
	/** Apply `change` if the row is still at `version`; `null` when it is not (or is gone). */
	abstract updateIfVersion(
		id: string,
		version: number,
		change: Partial<ListingContent> & ListingStateChange
	): Promise<ListingRecord | null>;
}
