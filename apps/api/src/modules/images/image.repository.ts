/**
 * Repository port for listing images (uploads). The images module is the only writer of the
 * `ListingImage` table; the listings module attaches and detaches through `ImageAttachmentsService`.
 */
import type { ListingImage, ListingStatus } from '../../generated/prisma/client.js';

export type ImageRecord = ListingImage;

export interface NewImage {
	uploaderId: string;
	objectKey: string;
	mimeType: string;
	sizeBytes: number;
	width: number;
	height: number;
}

/** An image with the status and owner of the listing it is on (for the read check). */
export type ImageWithListing = ImageRecord & {
	listing: { ownerId: string; status: ListingStatus } | null;
};

export interface AttachChange {
	position: number;
	alt: string;
	/** Set when the image was not on this listing before. */
	attachedAt: Date | null;
}

export abstract class ImageRepository {
	abstract create(input: NewImage): Promise<ImageRecord>;
	abstract findWithListing(id: string): Promise<ImageWithListing | null>;
	abstract findManyByIds(ids: readonly string[]): Promise<ImageRecord[]>;
	/** Images attached to the listings, by listing then position. */
	abstract findAttached(listingIds: readonly string[]): Promise<ImageRecord[]>;
	/** Detach every image of `listingId` not in `keepIds` (listingId null, `detachedAt` set). */
	abstract detachAllExcept(
		listingId: string,
		keepIds: readonly string[],
		at: Date
	): Promise<number>;
	/**
	 * Put the image on `listingId` at a position, only if it is still on that listing or still an
	 * unattached, never-detached upload of `ownerId`. `false` when another write got there first.
	 */
	abstract attach(
		id: string,
		listingId: string,
		ownerId: string,
		change: AttachChange
	): Promise<boolean>;
}
