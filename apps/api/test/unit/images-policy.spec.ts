/**
 * The image rules in `images.policy.ts`, called directly: who may see a photo, which photos a
 * listing may take, the upload verdict from what the bytes decoded as, and the file name shown in
 * upload messages. The HTTP and service suites reach only some of these branches.
 */
import { ACCEPTED_IMAGE_TYPES, LISTING_STATUSES, type ListingStatus } from '@karketplace/contracts';
import { describe, expect, it } from 'vitest';
import {
	canViewImage,
	displayFileName,
	isAttachable,
	uploadVerdict,
	type AttachFacts,
	type ImageAccessFacts,
	type ImageViewer
} from '../../src/modules/images/images.policy.js';

const UPLOADER_ID = 'uploader-1';
const OWNER_ID = 'owner-2';
const LISTING_ID = 'listing-1';

const uploader: ImageViewer = { id: UPLOADER_ID, isAdmin: false };
const owner: ImageViewer = { id: OWNER_ID, isAdmin: false };
const student: ImageViewer = { id: 'student-3', isAdmin: false };
const admin: ImageViewer = { id: 'admin-4', isAdmin: true };

const unattached: ImageAccessFacts = { uploaderId: UPLOADER_ID, listingId: null, listing: null };
const onListing = (status: ListingStatus): ImageAccessFacts => ({
	uploaderId: OWNER_ID,
	listingId: LISTING_ID,
	listing: { ownerId: OWNER_ID, status }
});

describe('NFR-SEC-03: a photo is shown only to the people allowed to see it', () => {
	it('shows an upload no listing uses to its uploader alone, administrators included', () => {
		expect(canViewImage(unattached, uploader)).toBe(true);
		expect(canViewImage(unattached, student)).toBe(false);
		expect(canViewImage(unattached, admin)).toBe(false);
	});

	it('treats a photo whose listing is gone like an upload no listing uses', () => {
		const orphan: ImageAccessFacts = {
			uploaderId: UPLOADER_ID,
			listingId: LISTING_ID,
			listing: null
		};

		expect(canViewImage(orphan, uploader)).toBe(true);
		expect(canViewImage(orphan, student)).toBe(false);
	});

	it.each(LISTING_STATUSES.filter((status) => status !== 'REMOVED'))(
		'shows a photo of a %s listing to every signed-in user',
		(status) => {
			for (const viewer of [owner, student, admin])
				expect(canViewImage(onListing(status), viewer)).toBe(true);
		}
	);

	it('shows a photo of a REMOVED listing only to its owner and administrators', () => {
		expect(canViewImage(onListing('REMOVED'), owner)).toBe(true);
		expect(canViewImage(onListing('REMOVED'), admin)).toBe(true);
		expect(canViewImage(onListing('REMOVED'), student)).toBe(false);
	});

	it('decides a REMOVED listing by its owner, not by who uploaded the photo', () => {
		const image: ImageAccessFacts = {
			uploaderId: UPLOADER_ID,
			listingId: LISTING_ID,
			listing: { ownerId: OWNER_ID, status: 'REMOVED' }
		};

		expect(canViewImage(image, uploader)).toBe(false);
		expect(canViewImage(image, owner)).toBe(true);
	});
});

describe('FR-LIST-02: a listing takes only its own photos or its owner’s unused uploads', () => {
	const image = (facts: Partial<AttachFacts>): AttachFacts => ({
		uploaderId: OWNER_ID,
		listingId: null,
		detachedAt: null,
		...facts
	});

	it('accepts an unused upload of the owner', () => {
		expect(isAttachable(image({}), LISTING_ID, OWNER_ID)).toBe(true);
	});

	it('keeps a photo already on this listing, whoever uploaded it', () => {
		expect(isAttachable(image({ listingId: LISTING_ID }), LISTING_ID, OWNER_ID)).toBe(true);
		expect(
			isAttachable(
				image({ listingId: LISTING_ID, uploaderId: 'someone-else' }),
				LISTING_ID,
				OWNER_ID
			)
		).toBe(true);
	});

	it('refuses an unused upload of another student', () => {
		expect(isAttachable(image({ uploaderId: 'someone-else' }), LISTING_ID, OWNER_ID)).toBe(false);
	});

	it('refuses a photo that another listing uses, even the owner’s own', () => {
		expect(isAttachable(image({ listingId: 'listing-2' }), LISTING_ID, OWNER_ID)).toBe(false);
	});

	it('never takes back a detached photo, not even on the listing it left', () => {
		const detachedAt = new Date('2026-11-30T00:00:00Z');

		expect(isAttachable(image({ detachedAt }), LISTING_ID, OWNER_ID)).toBe(false);
		expect(isAttachable(image({ detachedAt, listingId: LISTING_ID }), LISTING_ID, OWNER_ID)).toBe(
			false
		);
	});
});

describe('FR-LIST-09: the decoded bytes, not the declared type, decide an upload', () => {
	const accepted = ACCEPTED_IMAGE_TYPES;

	it.each(['jpeg', 'png', 'webp'])('accepts bytes that decode as %s', (format) => {
		expect(uploadVerdict('a.bin', 'text/plain', { kind: 'decoded', format }, accepted)).toEqual({
			ok: true
		});
	});

	it.each(['gif', 'heif', 'svg', 'tiff'])(
		'refuses bytes that decode as %s, even when declared as a JPEG',
		(format) => {
			expect(uploadVerdict('a.jpg', 'image/jpeg', { kind: 'decoded', format }, accepted)).toEqual({
				ok: false,
				message: 'a.jpg: use a JPEG, PNG or WebP image.'
			});
		}
	);

	it('says a declared photo type that does not decode could not be read', () => {
		for (const declared of ['image/png', 'IMAGE/PNG', 'image/WebP'])
			expect(uploadVerdict('a.png', declared, { kind: 'unreadable' }, accepted)).toEqual({
				ok: false,
				message: 'a.png: this file could not be read as an image.'
			});
	});

	it('asks for a JPEG, PNG or WebP when anything else does not decode', () => {
		for (const declared of ['application/pdf', 'image/gif', ''])
			expect(uploadVerdict('notes.pdf', declared, { kind: 'unreadable' }, accepted)).toEqual({
				ok: false,
				message: 'notes.pdf: use a JPEG, PNG or WebP image.'
			});
	});
});

describe('FR-LIST-09: upload messages name the file by its base name only', () => {
	it('drops any folder the browser sent with the name', () => {
		expect(displayFileName('C:\\fakepath\\lamp.png')).toBe('lamp.png');
		expect(displayFileName('photos/2026/lamp.png')).toBe('lamp.png');
		expect(displayFileName('  lamp.png  ')).toBe('lamp.png');
	});

	it('says "This file" when there is no usable name', () => {
		for (const name of [undefined, '', '   ', 'photos/'])
			expect(displayFileName(name)).toBe('This file');
	});

	it('keeps a name of 80 characters and shortens a longer one to 80', () => {
		const exact = `${'a'.repeat(76)}.png`;
		const long = `${'b'.repeat(100)}.png`;

		expect(displayFileName(exact)).toBe(exact);
		expect(displayFileName(`${'c'.repeat(77)}.png`)).toBe(`${'c'.repeat(77)}...`);
		expect(displayFileName(long)).toBe(`${'b'.repeat(77)}...`);
		expect(displayFileName(long)).toHaveLength(80);
	});
});
