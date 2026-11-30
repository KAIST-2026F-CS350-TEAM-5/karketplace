/**
 * The images module's face for the listings module: the images of listings (as contract views)
 * and attaching an ordered image list to a listing.
 */
import { Injectable } from '@nestjs/common';
import type { ListingImage } from '@karketplace/contracts';
import { isUuid } from '../../common/http/params.js';
import { Transactional } from '../../common/persistence/transactional.js';
import { ImageRepository } from './image.repository.js';
import { isAttachable } from './images.policy.js';
import { toListingImageView } from './images.views.js';

export interface ImageRef {
	id: string;
	/** Already defaulted by the caller (blank alt → listing title). */
	alt: string;
}

@Injectable()
export class ImageAttachmentsService {
	constructor(private readonly images: ImageRepository) {}

	/** Attached images per listing id, ordered by position. Listings without images are absent. */
	async imagesOf(listingIds: readonly string[]): Promise<Map<string, ListingImage[]>> {
		const rows = await this.images.findAttached(listingIds);
		const byListing = new Map<string, ListingImage[]>();
		for (const row of rows) {
			if (!row.listingId) continue;
			const list = byListing.get(row.listingId) ?? [];
			list.push(toListingImageView(row));
			byListing.set(row.listingId, list);
		}
		return byListing;
	}

	/**
	 * Make `refs` (in order) the images of `listingId`, owned by `ownerId`: positions from the
	 * order; images left out are detached for good (their objects are not deleted here). Joins the
	 * caller's transaction, which writes the listing. Returns `false`, having possibly written part
	 * of it, when an id is unknown, belongs to another listing or user, or was detached before; the
	 * caller then throws, which rolls back the listing and the images together.
	 */
	@Transactional()
	async attach(listingId: string, ownerId: string, refs: readonly ImageRef[]): Promise<boolean> {
		const ids = refs.map((ref) => ref.id.toLowerCase());
		if (!ids.every(isUuid) || new Set(ids).size !== ids.length) return false;
		const rows = new Map((await this.images.findManyByIds(ids)).map((row) => [row.id, row]));
		if (rows.size !== ids.length) return false;
		if (![...rows.values()].every((row) => isAttachable(row, listingId, ownerId))) return false;

		const now = new Date();
		await this.images.detachAllExcept(listingId, ids, now);
		for (const [position, ref] of refs.entries()) {
			const id = ids[position]!;
			const wasOnListing = rows.get(id)!.listingId === listingId;
			const attached = await this.images.attach(id, listingId, ownerId, {
				position,
				alt: ref.alt,
				attachedAt: wasOnListing ? null : now
			});
			if (!attached) return false;
		}
		return true;
	}
}
