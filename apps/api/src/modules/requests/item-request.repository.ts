/**
 * Repository port for item requests. A record is the generated Prisma `ItemRequest` row with its
 * deadline as the calendar day the domain uses (`yyyy-mm-dd`); the adapter converts the `DATE`
 * column both ways. The status in a record is the stored one (see `effectiveState` for what reads
 * show).
 */
import type {
	Category,
	Condition,
	IsoDate,
	RequestCloseReason,
	RequestSort,
	RequestStatus
} from '@karketplace/contracts';
import type { Page } from '../../common/persistence/pagination.js';
import type { ItemRequest } from '../../generated/prisma/client.js';

export type ItemRequestRecord = Omit<ItemRequest, 'deadline'> & { deadline: IsoDate | null };

export interface ItemRequestContent {
	title: string | null;
	description: string;
	category: Category | null;
	maxPrice: number | null;
	desiredCondition: Condition | null;
	/** A calendar day in Korea. */
	deadline: IsoDate | null;
}

export interface NewItemRequest extends ItemRequestContent {
	requesterId: string;
}

export interface ItemRequestStateChange {
	status: RequestStatus;
	closeReason: RequestCloseReason | null;
	closedAt: Date | null;
}

export interface ActiveRequestQuery {
	/** Today in Korea: requests whose deadline is before this day are left out. */
	today: IsoDate;
	/** Case-insensitive substring of the title or the description; wildcards are literal. */
	q?: string;
	/** Exact match; a request without a category never matches. */
	category?: Category;
	/** Exact match; a request without a desired condition never matches. */
	desiredCondition?: Condition;
	sort: RequestSort;
	limit: number;
	cursor?: string;
}

export abstract class ItemRequestRepository {
	abstract findById(id: string): Promise<ItemRequestRecord | null>;
	abstract findManyByIds(ids: readonly string[]): Promise<ItemRequestRecord[]>;
	abstract findByRequester(requesterId: string): Promise<ItemRequestRecord[]>;
	/**
	 * Stored ACTIVE and not past the deadline, filtered and in the order of `sort` (see the
	 * `listRequests` route). VALIDATION on a bad cursor or one written for another sort.
	 */
	abstract listActive(query: ActiveRequestQuery): Promise<Page<ItemRequestRecord>>;
	abstract create(input: NewItemRequest): Promise<ItemRequestRecord>;
	/**
	 * Take the row lock (`FOR UPDATE`) for the rest of the caller's transaction and return the
	 * row; `null` when it does not exist. A change that decides on what it reads locks first, so
	 * changes to one request serialize and each re-checks the state the previous one left.
	 */
	abstract lockById(id: string): Promise<ItemRequestRecord | null>;
	abstract update(
		id: string,
		change: ItemRequestContent | ItemRequestStateChange
	): Promise<ItemRequestRecord>;
	/** Apply `change` to every request stored ACTIVE with `deadline < today`; the changed rows. */
	abstract closeOverdue(
		today: IsoDate,
		change: ItemRequestStateChange
	): Promise<ItemRequestRecord[]>;
}
