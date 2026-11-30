/**
 * A port for what a listing change means for records other modules keep about the listing (its
 * exchanges, in SDD 5.5.1), so the listings module never imports them (SDD 5.8.1: imports stay
 * one-way). A module that keeps such records implements `ListingLifecycleHooks` and binds it once
 * at start-up, for example:
 *
 *   @Injectable()
 *   export class ExchangeListingHooks extends ListingLifecycleHooks implements OnModuleInit {
 *     constructor(private readonly lifecycle: ListingLifecycle, ...) { super(); }
 *     onModuleInit() { this.lifecycle.bind(this); }
 *     async onListingRemoved(listing, cause) { ...cancel PROPOSED and AGREED transactions... }
 *     ...
 *   }
 *
 * No module binds one yet, so `NoopListingLifecycleHooks` answers: nothing to cancel, nothing
 * agreed. Every hook runs inside the listing's `@Transactional()` write, after the listing row
 * changed, so a hook that throws rolls the whole change back, and a hook's writes and events
 * commit with it.
 */
import { Injectable, Logger } from '@nestjs/common';
import type { ListingRecord } from './listing.repository.js';

/** Who removed the listing; picks the cancel reason ("…by its owner." / "…by an administrator."). */
export type ListingRemovalCause = 'OWNER' | 'ADMIN';

export abstract class ListingLifecycleHooks {
	/**
	 * The listing is now REMOVED (`listing` is the updated row). An implementation cancels its open
	 * (PROPOSED and AGREED) transactions with `canceledBy: null` and reason "The listing was removed
	 * by its owner." / "The listing was removed by an administrator.", and announces what that
	 * changes. It does not call `ListingStateService.release` for them: the listing stays REMOVED.
	 */
	abstract onListingRemoved(listing: ListingRecord, cause: ListingRemovalCause): Promise<void>;

	/**
	 * Asked before External Completion: `true` blocks it with CONFLICT "This listing is reserved.
	 * Complete or cancel the exchange instead." An AGREED transaction always means a RESERVED
	 * listing, so this is a guard against drift; PROPOSED transactions do not count.
	 */
	abstract hasAgreedTransaction(listingId: string): Promise<boolean>;

	/**
	 * The listing is now COMPLETED by its owner outside Karketplace. An implementation cancels its
	 * PROPOSED transactions with reason "The owner marked the item as exchanged elsewhere.", as
	 * above.
	 */
	abstract onListingCompletedExternally(listing: ListingRecord): Promise<void>;
}

/** The hooks while no module has bound its own. */
export class NoopListingLifecycleHooks extends ListingLifecycleHooks {
	async onListingRemoved(): Promise<void> {}

	async hasAgreedTransaction(): Promise<boolean> {
		return false;
	}

	async onListingCompletedExternally(): Promise<void> {}
}

/**
 * Holds the bound hooks. Exported by `ListingsModule`; the implementing module calls `bind` once in
 * its `onModuleInit` (Nest runs every `onModuleInit` before the app serves requests).
 */
@Injectable()
export class ListingLifecycle {
	private readonly logger = new Logger('ListingLifecycle');
	private current: ListingLifecycleHooks = new NoopListingLifecycleHooks();
	private bound = false;

	bind(hooks: ListingLifecycleHooks): void {
		if (this.bound) throw new Error('ListingLifecycleHooks are already bound');
		this.current = hooks;
		this.bound = true;
		this.logger.log(`Bound ${hooks.constructor.name}`);
	}

	get hooks(): ListingLifecycleHooks {
		return this.current;
	}
}
