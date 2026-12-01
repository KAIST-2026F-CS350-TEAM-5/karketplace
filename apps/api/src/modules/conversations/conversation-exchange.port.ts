/**
 * What conversations need to know about exchanges, without the conversations module importing the
 * exchange module (exchange imports conversations, never the reverse). The exchange module
 * implements `ConversationExchangeView` and binds it at start-up:
 *
 *   @Injectable()
 *   export class ExchangeConversationView extends ConversationExchangeView implements OnModuleInit {
 *     constructor(private readonly registry: ConversationExchange, ...) { super(); }
 *     onModuleInit() { this.registry.bind(this); }
 *     async reservationHolders(listingIds) { ...AGREED transactions of these listings... }
 *     async latestTransactionDetail(conversationId, viewerId) { ...active, else latest... }
 *   }
 *   // ExchangeModule: imports: [ConversationsModule, ...], providers: [ExchangeConversationView]
 *
 * Until something is bound, `NoExchangeView` answers "no transaction exists". Both methods are
 * reads; they join the caller's transaction when there is one.
 */
import { Injectable, Logger } from '@nestjs/common';
import type { TransactionDetail } from '@karketplace/contracts';

/** The pair holding a listing's reservation (its AGREED transaction). */
export interface ReservationHolder {
	/** The listing owner. */
	providerId: string;
	/** The other student (the conversation's counterpart). */
	receiverId: string;
}

export abstract class ConversationExchangeView {
	/**
	 * For each listing id that has an AGREED transaction, its provider and receiver. Listings
	 * without one are absent from the map. Called with the ids of RESERVED listings only, batched
	 * for the conversation list (one call per page).
	 */
	abstract reservationHolders(
		listingIds: readonly string[]
	): Promise<Map<string, ReservationHolder>>;

	/**
	 * `ConversationDetail.transaction`: this conversation's active (PROPOSED or AGREED)
	 * transaction, else its most recent one (any status), as seen by `viewerId` (a participant;
	 * meeting locations included); `null` when the conversation never had one (always `null` for
	 * request conversations). Its `status` also decides `canStartExchange`.
	 */
	abstract latestTransactionDetail(
		conversationId: string,
		viewerId: string
	): Promise<TransactionDetail | null>;
}

/** Default: no transactions exist yet. */
export class NoExchangeView extends ConversationExchangeView {
	async reservationHolders(): Promise<Map<string, ReservationHolder>> {
		return new Map();
	}

	async latestTransactionDetail(): Promise<TransactionDetail | null> {
		return null;
	}
}

/**
 * Holds the bound view. Exported by `ConversationsModule`; the implementing module calls `bind`
 * once in its `onModuleInit` (Nest runs every `onModuleInit` before the app serves requests).
 */
@Injectable()
export class ConversationExchange {
	private readonly logger = new Logger('ConversationExchange');
	private current: ConversationExchangeView = new NoExchangeView();
	private bound = false;

	bind(view: ConversationExchangeView): void {
		if (this.bound) throw new Error('ConversationExchangeView is already bound');
		this.current = view;
		this.bound = true;
		this.logger.log(`Bound ${view.constructor.name}`);
	}

	get isBound(): boolean {
		return this.bound;
	}

	get view(): ConversationExchangeView {
		return this.current;
	}
}
