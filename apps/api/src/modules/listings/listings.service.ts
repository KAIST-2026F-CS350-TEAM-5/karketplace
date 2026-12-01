/**
 * Use cases behind `ListingsController`: search, read, create, edit, and the owner's status
 * changes (made by `ListingStateService`, which also holds the status changes no route makes yet).
 */
import { Injectable } from '@nestjs/common';
import type {
	Listing,
	ListingBody,
	ListingSearchQuery,
	ListingSnippet,
	UserSummary
} from '@karketplace/contracts';
import type { Principal } from '../../common/auth/auth.decorators.js';
import { conflict, forbidden, notFound, validation } from '../../common/errors/app-error.js';
import { EventBus } from '../../common/events/event-bus.js';
import type { Page } from '../../common/persistence/pagination.js';
import { Transactional } from '../../common/persistence/transactional.js';
import { ImageAttachmentsService } from '../images/image-attachments.service.js';
import { RestrictionPolicy } from '../users/restriction-policy.service.js';
import { UsersService } from '../users/users.service.js';
import { actorOf, ListingStateService } from './listing-state.service.js';
import {
	altOrTitle,
	authorize,
	isVisibleTo,
	LISTING_MESSAGES,
	SEARCHABLE_STATUSES,
	sortPriceOf,
	transition
} from './listing.policy.js';
import {
	ListingRepository,
	type ListingContent,
	type ListingRecord
} from './listing.repository.js';
import { toListingSnippet, toListingView } from './listings.views.js';

function contentOf(body: ListingBody): ListingContent {
	const price = body.exchangeType === 'SALE' ? body.price : null;
	return {
		title: body.title,
		category: body.category,
		description: body.description,
		condition: body.condition,
		exchangeType: body.exchangeType,
		price,
		sortPrice: sortPriceOf(body.exchangeType, price)
	};
}

const imagesNotReady = () =>
	validation(LISTING_MESSAGES.invalidSummary, { images: LISTING_MESSAGES.imagesNotReady });

function unknownOwner(id: string): UserSummary {
	return { id, displayName: 'Unknown student' };
}

@Injectable()
export class ListingsService {
	constructor(
		private readonly listings: ListingRepository,
		private readonly state: ListingStateService,
		private readonly attachments: ImageAttachmentsService,
		private readonly users: UsersService,
		private readonly restrictions: RestrictionPolicy,
		private readonly events: EventBus
	) {}

	/** Browse: AVAILABLE and RESERVED only, one page of views. */
	async search(query: ListingSearchQuery): Promise<Page<Listing>> {
		const page = await this.listings.search({ ...query, statuses: SEARCHABLE_STATUSES });
		return { items: await this.toViews(page.items), nextCursor: page.nextCursor };
	}

	async get(me: Principal, id: string): Promise<Listing> {
		return this.toView(await this.getVisibleOrFail(id, me));
	}

	findById(id: string): Promise<ListingRecord | null> {
		return this.listings.findById(id);
	}

	/** Internal records for the administrator's report previews. */
	findManyByIds(ids: readonly string[]): Promise<ListingRecord[]> {
		return this.listings.findManyByIds(ids);
	}

	async getOrFail(id: string): Promise<ListingRecord> {
		const listing = await this.findById(id);
		if (!listing) throw notFound(LISTING_MESSAGES.notFound);
		return listing;
	}

	async listByOwner(ownerId: string): Promise<Listing[]> {
		return this.toViews(await this.listings.findByOwner(ownerId));
	}

	/** Internal summaries for callers that have already checked conversation membership. */
	async snippets(ids: readonly string[]): Promise<Map<string, ListingSnippet>> {
		const records = await this.listings.findManyByIds(ids);
		const images = await this.attachments.imagesOf(records.map((record) => record.id));
		return new Map(
			records.map((record) => [
				record.id,
				toListingSnippet(record, images.get(record.id)?.[0]?.url ?? null)
			])
		);
	}

	@Transactional()
	async create(me: Principal, body: ListingBody): Promise<Listing> {
		await this.restrictions.assertAllowed(me.id, 'POST_CONTENT');
		const listing = await this.listings.create({ ownerId: me.id, ...contentOf(body) });
		await this.attachImages(listing.id, me.id, body);
		await this.events.publish('listing.changed', { listingId: listing.id, ownerId: me.id });
		return this.toView(listing);
	}

	/**
	 * Order of checks as in the route comment: NOT_FOUND (also a removed listing of someone else),
	 * FORBIDDEN, RESTRICTED, CONFLICT (status), CONFLICT (version), VALIDATION (images). Status
	 * does not change (`edit` keeps it).
	 */
	@Transactional()
	async update(
		me: Principal,
		id: string,
		body: ListingBody,
		version: number | null
	): Promise<Listing> {
		const listing = await this.getVisibleOrFail(id, me);
		const allowed = authorize('edit', listing.ownerId, actorOf(me));
		if (!allowed.ok) throw forbidden(allowed.message);
		await this.restrictions.assertAllowed(me.id, 'POST_CONTENT');
		const decision = transition('edit', listing.status);
		if (decision.outcome === 'conflict') throw conflict(decision.message);
		if (version === null || version !== listing.version) throw conflict(LISTING_MESSAGES.stale);

		// The conditional update takes the row lock first, so concurrent edits serialize here.
		const updated = await this.listings.updateIfVersion(listing.id, version, contentOf(body));
		if (!updated) throw conflict(LISTING_MESSAGES.stale);
		await this.attachImages(listing.id, me.id, body);
		await this.events.publish('listing.changed', { listingId: updated.id, ownerId: me.id });
		return this.toView(updated);
	}

	/** `removeListing`: no restriction guard, a restricted owner may still take a listing down. */
	async remove(me: Principal, id: string): Promise<Listing> {
		return this.toView(await this.state.removeByOwner(id, me));
	}

	/**
	 * `completeListingExternally`: AVAILABLE → COMPLETED without a transaction. No restriction
	 * guard, like removal: it only takes the listing off the market.
	 */
	async completeExternally(me: Principal, id: string): Promise<Listing> {
		return this.toView(await this.state.completeExternally(id, me));
	}

	/**
	 * The listing, or NOT_FOUND: "This listing does not exist.", or "This listing was removed and
	 * is no longer available." for a REMOVED listing the viewer neither owns nor moderates.
	 */
	private async getVisibleOrFail(id: string, viewer: Principal): Promise<ListingRecord> {
		const listing = await this.getOrFail(id);
		if (!isVisibleTo(listing, viewer)) throw notFound(LISTING_MESSAGES.removed);
		return listing;
	}

	/** Views of the records, in their order: two queries in all (photos, owners). */
	private async toViews(records: readonly ListingRecord[]): Promise<Listing[]> {
		if (records.length === 0) return [];
		const [images, owners] = await Promise.all([
			this.attachments.imagesOf(records.map((r) => r.id)),
			this.users.summaries(records.map((r) => r.ownerId))
		]);
		return records.map((r) =>
			toListingView(r, owners.get(r.ownerId) ?? unknownOwner(r.ownerId), images.get(r.id) ?? [])
		);
	}

	private async toView(record: ListingRecord): Promise<Listing> {
		const [view] = await this.toViews([record]);
		return view!;
	}

	private async attachImages(listingId: string, ownerId: string, body: ListingBody): Promise<void> {
		const refs = body.images.map((image) => ({
			id: image.id,
			alt: altOrTitle(image.alt, body.title)
		}));
		if (!(await this.attachments.attach(listingId, ownerId, refs))) throw imagesNotReady();
	}
}
