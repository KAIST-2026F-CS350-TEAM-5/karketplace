/**
 * Image rules, pure (no I/O): who may see an image, which images a listing may take, and the
 * upload verdict from what the bytes decoded as. The messages are those `routes.uploadImage` lists.
 */
import type { ListingStatus } from '@karketplace/contracts';

/** Formats accepted after decoding (sharp's names). The declared MIME type is never trusted. */
export const ACCEPTED_DECODED_FORMATS = ['jpeg', 'png', 'webp'] as const;

export const UPLOAD_MESSAGES = {
	wrongType: (name: string) => `${name}: use a JPEG, PNG or WebP image.`,
	tooLarge: (name: string, maxMegabytes: number) =>
		`${name}: the file is larger than ${maxMegabytes} MB.`,
	unreadable: (name: string) => `${name}: this file could not be read as an image.`,
	missing: 'Choose a photo to upload.'
} as const;

export const IMAGE_NOT_FOUND = 'This photo does not exist.';

export interface ImageViewer {
	id: string;
	isAdmin: boolean;
}

export interface ImageAccessFacts {
	uploaderId: string;
	listingId: string | null;
	/** The listing the image is attached to, if any. */
	listing: { ownerId: string; status: ListingStatus } | null;
}

/**
 * `GET /images/:id`: an upload not attached (never or no longer) is visible only to its uploader;
 * an image of a REMOVED listing only to the listing owner and administrators; any other image to
 * every signed-in user.
 */
export function canViewImage(image: ImageAccessFacts, viewer: ImageViewer): boolean {
	if (image.listingId === null || image.listing === null) return image.uploaderId === viewer.id;
	if (image.listing.status === 'REMOVED') {
		return image.listing.ownerId === viewer.id || viewer.isAdmin;
	}
	return true;
}

export interface AttachFacts {
	uploaderId: string;
	listingId: string | null;
	detachedAt: Date | null;
}

/**
 * Whether `image` may be on listing `listingId` (owned by `ownerId`) after a create or edit: it is
 * already on this listing, or it is an upload of the owner that no listing has used. A detached
 * image never comes back (it only waits to be deleted), and an image belongs to one listing only.
 */
export function isAttachable(image: AttachFacts, listingId: string, ownerId: string): boolean {
	if (image.detachedAt !== null) return false;
	if (image.listingId === listingId) return true;
	return image.listingId === null && image.uploaderId === ownerId;
}

export type DecodeOutcome =
	| { kind: 'decoded'; format: string }
	/** The bytes are not an image the decoder knows, or they are damaged. */
	| { kind: 'unreadable' };

export type UploadVerdict = { ok: true } | { ok: false; message: string };

/**
 * Accept only what decodes as JPEG, PNG or WebP. When nothing decodes, the message depends on what
 * the browser declared: an accepted type that fails to decode is "could not be read", anything
 * else is "use a JPEG, PNG or WebP image".
 */
export function uploadVerdict(
	fileName: string,
	declaredType: string,
	decoded: DecodeOutcome,
	acceptedDeclaredTypes: readonly string[]
): UploadVerdict {
	if (decoded.kind === 'decoded') {
		return (ACCEPTED_DECODED_FORMATS as readonly string[]).includes(decoded.format)
			? { ok: true }
			: { ok: false, message: UPLOAD_MESSAGES.wrongType(fileName) };
	}
	return acceptedDeclaredTypes.includes(declaredType.toLowerCase())
		? { ok: false, message: UPLOAD_MESSAGES.unreadable(fileName) }
		: { ok: false, message: UPLOAD_MESSAGES.wrongType(fileName) };
}

/** The name shown in upload messages: the client's file name, trimmed and bounded. */
export function displayFileName(originalName: string | undefined): string {
	const base = (originalName ?? '').split(/[\\/]/).pop()?.trim() ?? '';
	if (base === '') return 'This file';
	return base.length > 80 ? `${base.slice(0, 77)}...` : base;
}
