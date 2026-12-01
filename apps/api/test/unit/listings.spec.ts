/**
 * The listing use cases (`ListingsService`, `ListingStateService`) with their Prisma adapters over
 * the memory database: what is stored, what is answered, which events and audit entries follow.
 */
import { randomUUID } from 'node:crypto';
import type { ListingBody } from '@karketplace/contracts';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Principal } from '../../src/common/auth/auth.decorators.js';
import {
	ListingLifecycle,
	ListingLifecycleHooks,
	type ListingRemovalCause
} from '../../src/modules/listings/listing-lifecycle.hooks.js';
import { ListingStateService } from '../../src/modules/listings/listing-state.service.js';
import type { ListingRecord } from '../../src/modules/listings/listing.repository.js';
import { ListingsService } from '../../src/modules/listings/listings.service.js';
import { RestrictionPolicy } from '../../src/modules/users/restriction-policy.service.js';
import { startListings, type Listings } from './support/listings.js';
import { failure, principalOf } from './support/memory-app.js';

let app: Listings;
let listings: ListingsService;
let state: ListingStateService;
let owner: Principal;
let other: Principal;
let admin: Principal;

beforeAll(async () => {
	app = await startListings();
	listings = app.get(ListingsService);
	state = app.get(ListingStateService);
	owner = principalOf(app.users.add({ email: 'kim@kaist.ac.kr', displayName: 'Kim Seller' }));
	other = principalOf(app.users.add({ email: 'lee@kaist.ac.kr', displayName: 'Lee Buyer' }));
	admin = principalOf(app.users.add({ email: 'admin@kaist.ac.kr', role: 'ADMIN' }));
});

afterAll(async () => {
	await app.close();
});

beforeEach(() => {
	app.events.length = 0;
});

/** An unattached upload of `uploaderId`, as `POST /uploads/images` leaves it. */
const upload = (uploaderId: string) => app.database.insertUpload(uploaderId);

function body(
	images: { id: string; alt?: string }[],
	fields: Partial<ListingBody> = {}
): ListingBody {
	return {
		title: 'Desk lamp',
		category: 'ELECTRONICS',
		description: 'Bright and adjustable.',
		condition: 'USED',
		exchangeType: 'SALE',
		price: 12_000,
		images: images.map(({ id, alt = '' }) => ({ id, alt })),
		...fields
	};
}

const row = (id: string) => app.database.listing.find({ id });
const imageRow = (id: string) => app.database.listingImage.find({ id });

/**
 * Another change to the listing commits right after the next read of it (an edit, say). The
 * memory database rolls that change back with the refused call, so tests check the status only.
 */
function overtakeNextRead(id: string): void {
	const table = app.database.listing;
	const findUnique = table.findUnique.bind(table);
	table.findUnique = async (args) => {
		table.findUnique = findUnique;
		const found = await findUnique(args);
		table.rows = table.rows.map((r) => (r.id === id ? { ...r, version: r.version + 1 } : r));
		return found;
	};
}

const OVERTAKEN = {
	code: 'CONFLICT',
	message: 'This listing changed in the meantime. Reload it and try again.'
};

describe('FR-LIST-01: a signed-in student publishes a listing with photos', () => {
	it('stores the listing with its photos in order and answers the view the web client reads', async () => {
		const front = upload(owner.id);
		const back = upload(owner.id);

		const listing = await listings.create(
			owner,
			body([{ id: back.id, alt: 'Back of the lamp' }, { id: front.id }])
		);

		expect(listing).toEqual({
			id: expect.any(String),
			owner: { id: owner.id, displayName: 'Kim Seller' },
			title: 'Desk lamp',
			category: 'ELECTRONICS',
			description: 'Bright and adjustable.',
			condition: 'USED',
			exchangeType: 'SALE',
			price: 12_000,
			status: 'AVAILABLE',
			images: [
				{ id: back.id, url: `/api/v1/images/${back.id}`, alt: 'Back of the lamp', position: 0 },
				{ id: front.id, url: `/api/v1/images/${front.id}`, alt: 'Desk lamp', position: 1 }
			],
			createdAt: expect.stringMatching(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/),
			updatedAt: expect.stringMatching(/Z$/),
			version: 1,
			completedExternally: false
		});
		expect(row(listing.id)).toMatchObject({ ownerId: owner.id, price: 12_000, sortPrice: 12_000 });
		expect(imageRow(front.id)).toMatchObject({
			listingId: listing.id,
			attachedAt: expect.any(Date)
		});
	});

	it('announces the new listing after it is stored', async () => {
		const listing = await listings.create(owner, body([{ id: upload(owner.id).id }]));

		expect(app.events.map((e) => [e.name, e.payload])).toEqual([
			['listing.changed', { listingId: listing.id, ownerId: owner.id }]
		]);
	});

	it('stores a giveaway without a price', async () => {
		const listing = await listings.create(
			owner,
			body([{ id: upload(owner.id).id }], { exchangeType: 'GIVEAWAY', price: null })
		);

		expect(listing).toMatchObject({ exchangeType: 'GIVEAWAY', price: null });
		expect(row(listing.id)).toMatchObject({ price: null, sortPrice: 0 });
	});
});

const NOT_READY = {
	code: 'VALIDATION',
	message: 'Some details are missing or invalid. The listing was not published.',
	fieldErrors: { images: 'One or more photos have not finished uploading.' }
};

describe('FR-LIST-09: a listing takes only uploads of its owner that no listing uses', () => {
	it('refuses a photo another student uploaded and stores nothing', async () => {
		const mine = upload(owner.id);
		const theirs = upload(other.id);
		const before = app.database.listing.rows.length;

		expect(
			await failure(listings.create(owner, body([{ id: mine.id }, { id: theirs.id }])))
		).toEqual(NOT_READY);
		expect(app.database.listing.rows).toHaveLength(before);
		expect(imageRow(mine.id)).toMatchObject({ listingId: null, attachedAt: null });
		expect(app.events).toEqual([]);
	});

	it('refuses a photo already on another listing', async () => {
		const photo = upload(owner.id);
		const first = await listings.create(owner, body([{ id: photo.id }]));

		expect(await failure(listings.create(owner, body([{ id: photo.id }])))).toEqual(NOT_READY);
		expect(imageRow(photo.id)?.listingId).toBe(first.id);
	});

	it('refuses an id that names no upload', async () => {
		for (const id of [randomUUID(), 'not-an-id'])
			expect(await failure(listings.create(owner, body([{ id }])))).toEqual(NOT_READY);
	});
});

const STALE = {
	code: 'CONFLICT',
	message:
		'This listing changed since you opened it. Your edits are kept; review the latest version and save again.',
	fieldErrors: undefined
};

describe('FR-LIST-05: the owner edits a listing with the version they loaded', () => {
	it('replaces the fields, raises the version and announces the change', async () => {
		const listing = await listings.create(owner, body([{ id: upload(owner.id).id }]));
		app.events.length = 0;

		const edited = await listings.update(
			owner,
			listing.id,
			body(listing.images, { title: 'Desk lamp, white', exchangeType: 'GIVEAWAY', price: null }),
			1
		);

		expect(edited).toMatchObject({
			title: 'Desk lamp, white',
			exchangeType: 'GIVEAWAY',
			price: null,
			status: 'AVAILABLE',
			version: 2
		});
		expect(row(listing.id)).toMatchObject({ version: 2, price: null, sortPrice: 0 });
		expect(app.events.map((e) => e.name)).toEqual(['listing.changed']);
	});

	it('refuses a stale or missing version and keeps the listing as it is', async () => {
		const listing = await listings.create(owner, body([{ id: upload(owner.id).id }]));
		await listings.update(owner, listing.id, body(listing.images, { title: 'Second' }), 1);

		// `If-Match` may carry any safe integer, far past what the version column holds.
		for (const version of [1, 3, Number.MAX_SAFE_INTEGER, null])
			expect(
				await failure(listings.update(owner, listing.id, body(listing.images), version))
			).toEqual(STALE);
		expect(row(listing.id)).toMatchObject({ title: 'Second', version: 2 });
	});

	it('keeps, reorders and adds photos; one left out is detached for good', async () => {
		const [a, b, c] = [upload(owner.id), upload(owner.id), upload(owner.id)];
		const listing = await listings.create(owner, body([{ id: a.id }, { id: b.id }]));

		const edited = await listings.update(
			owner,
			listing.id,
			body([{ id: c.id, alt: 'New photo' }, { id: a.id }]),
			1
		);

		expect(edited.images.map((i) => [i.id, i.position, i.alt])).toEqual([
			[c.id, 0, 'New photo'],
			[a.id, 1, 'Desk lamp']
		]);
		expect(imageRow(b.id)).toMatchObject({ listingId: null, detachedAt: expect.any(Date) });
		expect(
			await failure(listings.update(owner, listing.id, body([{ id: b.id }]), edited.version))
		).toEqual(NOT_READY);
		expect(row(listing.id)?.version).toBe(edited.version);
		expect(imageRow(c.id)?.listingId).toBe(listing.id);
	});

	it('edits a reserved listing and keeps it reserved', async () => {
		const listing = await listings.create(owner, body([{ id: upload(owner.id).id }]));
		await state.reserve(listing.id);

		const edited = await listings.update(owner, listing.id, body(listing.images), 2);
		expect(edited).toMatchObject({ status: 'RESERVED', version: 3 });
	});

	it('refuses to edit a completed or removed listing', async () => {
		const done = await listings.create(owner, body([{ id: upload(owner.id).id }]));
		await listings.completeExternally(owner, done.id);
		expect(await failure(listings.update(owner, done.id, body(done.images), 2))).toMatchObject({
			code: 'CONFLICT',
			message: 'A completed listing can no longer be edited.'
		});

		const gone = await listings.create(owner, body([{ id: upload(owner.id).id }]));
		await listings.remove(owner, gone.id);
		expect(await failure(listings.update(owner, gone.id, body(gone.images), 2))).toMatchObject({
			code: 'CONFLICT',
			message: 'A removed listing can no longer be edited.'
		});
	});
});

describe('FR-LIST-07: no student edits, removes or completes the listing of another (BR-03)', () => {
	let listing: Awaited<ReturnType<ListingsService['create']>>;

	beforeAll(async () => {
		listing = await listings.create(owner, body([{ id: upload(owner.id).id }]));
	});

	it('answers FORBIDDEN and changes nothing', async () => {
		const theirs = upload(other.id);
		expect(
			await failure(listings.update(other, listing.id, body([{ id: theirs.id }]), 1))
		).toMatchObject({ code: 'FORBIDDEN', message: 'Only the owner can edit this listing.' });
		expect(await failure(listings.remove(other, listing.id))).toMatchObject({
			code: 'FORBIDDEN',
			message: 'Only the owner can remove this listing.'
		});
		expect(await failure(listings.completeExternally(other, listing.id))).toMatchObject({
			code: 'FORBIDDEN',
			message: 'Only the owner can close this listing.'
		});
		expect(row(listing.id)).toMatchObject({ status: 'AVAILABLE', version: 1 });
	});

	it('does not let an administrator edit or complete it either', async () => {
		expect(
			await failure(listings.update(admin, listing.id, body(listing.images), 1))
		).toMatchObject({ code: 'FORBIDDEN' });
		expect(await failure(listings.completeExternally(admin, listing.id))).toMatchObject({
			code: 'FORBIDDEN'
		});
	});

	it('answers NOT_FOUND for an unknown listing', async () => {
		for (const call of [
			() => listings.update(owner, randomUUID(), body(listing.images), 1),
			() => listings.remove(owner, randomUUID()),
			() => listings.completeExternally(owner, randomUUID()),
			() => listings.get(owner, randomUUID())
		])
			expect(await failure(call())).toMatchObject({
				code: 'NOT_FOUND',
				message: 'This listing does not exist.'
			});
	});

	it('does not reveal a removed listing of another student', async () => {
		const gone = await listings.create(owner, body([{ id: upload(owner.id).id }]));
		await listings.remove(owner, gone.id);

		for (const call of [
			() => listings.update(other, gone.id, body(gone.images), 2),
			() => listings.remove(other, gone.id),
			() => listings.completeExternally(other, gone.id),
			() => listings.get(other, gone.id)
		])
			expect(await failure(call())).toMatchObject({
				code: 'NOT_FOUND',
				message: 'This listing was removed and is no longer available.'
			});
	});
});

describe('FR-LIST-05: the owner removes a listing', () => {
	it('marks it REMOVED, records it and announces the status change', async () => {
		const listing = await listings.create(owner, body([{ id: upload(owner.id).id }]));
		app.events.length = 0;

		const removed = await listings.remove(owner, listing.id);

		expect(removed).toMatchObject({ id: listing.id, status: 'REMOVED', version: 2 });
		expect(row(listing.id)).toMatchObject({ status: 'REMOVED', removedAt: expect.any(Date) });
		expect(app.events.map((e) => [e.name, e.payload])).toEqual([
			['listing.changed', { listingId: listing.id, ownerId: owner.id }],
			[
				'listing.statusChanged',
				{
					listingId: listing.id,
					ownerId: owner.id,
					from: 'AVAILABLE',
					to: 'REMOVED',
					actorId: owner.id
				}
			]
		]);
		expect(app.database.auditLog.find({ targetId: listing.id })).toMatchObject({
			action: 'listing.removed',
			actorId: owner.id,
			targetType: 'Listing'
		});
	});

	it('removes a listing once', async () => {
		const listing = await listings.create(owner, body([{ id: upload(owner.id).id }]));
		await listings.remove(owner, listing.id);

		expect(await failure(listings.remove(owner, listing.id))).toMatchObject({
			code: 'CONFLICT',
			message: 'This listing is already removed.'
		});
	});

	it('refuses a removal another change got to first, without the edit form’s message', async () => {
		const listing = await listings.create(owner, body([{ id: upload(owner.id).id }]));
		overtakeNextRead(listing.id);

		expect(await failure(listings.remove(owner, listing.id))).toMatchObject(OVERTAKEN);
		expect(row(listing.id)?.status).toBe('AVAILABLE');
		expect(app.database.auditLog.find({ targetId: listing.id })).toBeUndefined();
	});

	it('lets the owner remove a completed listing', async () => {
		const listing = await listings.create(owner, body([{ id: upload(owner.id).id }]));
		await listings.completeExternally(owner, listing.id);

		expect(await listings.remove(owner, listing.id)).toMatchObject({
			status: 'REMOVED',
			version: 3
		});
	});
});

describe('FR-LIST-06: the owner marks a listing exchanged outside the service', () => {
	it('completes an available listing without an exchange and records it', async () => {
		const listing = await listings.create(owner, body([{ id: upload(owner.id).id }]));
		app.events.length = 0;

		const done = await listings.completeExternally(owner, listing.id);

		expect(done).toMatchObject({ status: 'COMPLETED', completedExternally: true, version: 2 });
		expect(row(listing.id)).toMatchObject({ completedAt: expect.any(Date) });
		expect(app.events.map((e) => e.name)).toEqual(['listing.changed', 'listing.statusChanged']);
		expect(app.database.auditLog.find({ targetId: listing.id })?.action).toBe(
			'listing.completedExternally'
		);
	});

	it('sends a reserved listing to its exchange', async () => {
		const listing = await listings.create(owner, body([{ id: upload(owner.id).id }]));
		await state.reserve(listing.id);

		expect(await failure(listings.completeExternally(owner, listing.id))).toMatchObject({
			code: 'CONFLICT',
			message: 'This listing is reserved. Complete or cancel the exchange instead.'
		});
	});

	it('refuses a completion another change got to first', async () => {
		const listing = await listings.create(owner, body([{ id: upload(owner.id).id }]));
		overtakeNextRead(listing.id);

		expect(await failure(listings.completeExternally(owner, listing.id))).toMatchObject(OVERTAKEN);
		expect(row(listing.id)?.status).toBe('AVAILABLE');
	});
});

describe('SDD 5.5.1: an exchange reserves, releases and completes a listing', () => {
	it('reserves an available listing and releases it again', async () => {
		const listing = await listings.create(owner, body([{ id: upload(owner.id).id }]));
		app.events.length = 0;

		expect((await state.reserve(listing.id)).status).toBe('RESERVED');
		expect((await state.release(listing.id)).status).toBe('AVAILABLE');
		expect(
			app.events.filter((e) => e.name === 'listing.statusChanged').map((e) => e.payload)
		).toEqual([
			{
				listingId: listing.id,
				ownerId: owner.id,
				from: 'AVAILABLE',
				to: 'RESERVED',
				actorId: null
			},
			{ listingId: listing.id, ownerId: owner.id, from: 'RESERVED', to: 'AVAILABLE', actorId: null }
		]);
		expect(await failure(state.release(listing.id))).toMatchObject({
			code: 'CONFLICT',
			message: 'This listing is not reserved.'
		});
	});

	it('refuses a reservation another change got to first', async () => {
		const listing = await listings.create(owner, body([{ id: upload(owner.id).id }]));
		overtakeNextRead(listing.id);

		expect(await failure(state.reserve(listing.id))).toMatchObject(OVERTAKEN);
		expect(row(listing.id)?.status).toBe('AVAILABLE');
	});

	it('completes a reserved listing as an exchange, not externally', async () => {
		const listing = await listings.create(owner, body([{ id: upload(owner.id).id }]));
		await state.reserve(listing.id);

		expect(await state.complete(listing.id)).toMatchObject({
			status: 'COMPLETED',
			completedExternally: false,
			version: 3
		});
	});

	it('leaves a removed listing removed when its exchange ends', async () => {
		const listing = await listings.create(owner, body([{ id: upload(owner.id).id }]));
		await state.reserve(listing.id);
		await listings.remove(owner, listing.id);
		app.events.length = 0;

		expect(await state.release(listing.id)).toMatchObject({ status: 'REMOVED', version: 3 });
		expect(await state.complete(listing.id)).toMatchObject({ status: 'REMOVED', version: 3 });
		expect(app.events).toEqual([]);
	});

	it('lets an administrator remove any listing, recorded as a moderation removal', async () => {
		const listing = await listings.create(owner, body([{ id: upload(owner.id).id }]));

		expect((await state.removeByAdmin(listing.id, admin)).status).toBe('REMOVED');
		expect(app.database.auditLog.find({ targetId: listing.id })).toMatchObject({
			action: 'listing.removedByAdmin',
			actorId: admin.id
		});
		const second = await listings.create(owner, body([{ id: upload(owner.id).id }]));
		expect(await failure(state.removeByAdmin(second.id, other))).toMatchObject({
			code: 'FORBIDDEN',
			message: 'Only administrators can use moderation tools.'
		});
	});
});

describe('BR-10: a restricted account cannot post or edit, but can take its listing off the market', () => {
	let restricted: Principal;

	beforeAll(() => {
		restricted = principalOf(app.users.add({ email: 'park@kaist.ac.kr' }));
	});

	it('refuses to publish or edit under a POST_CONTENT restriction, and stores nothing', async () => {
		const photo = upload(restricted.id);
		const listing = await listings.create(restricted, body([{ id: photo.id }]));
		const sold = await listings.create(restricted, body([{ id: upload(restricted.id).id }]));
		const before = app.database.listing.rows.length;
		app.restrictions.add(restricted.id, { scope: 'POST_CONTENT', reason: 'Spam' });
		await app.get(RestrictionPolicy).restrictionsChanged(restricted.id);

		const refused = await failure(
			listings.create(restricted, body([{ id: upload(restricted.id).id }]))
		);
		expect(refused).toMatchObject({ code: 'RESTRICTED' });
		expect(refused.message).toMatch(
			/^Your account is restricted from posting listings and requests\. Reason: Spam$/
		);
		expect(app.database.listing.rows).toHaveLength(before);
		expect(
			await failure(listings.update(restricted, listing.id, body(listing.images), 1))
		).toMatchObject({ code: 'RESTRICTED' });

		expect(await listings.remove(restricted, listing.id)).toMatchObject({ status: 'REMOVED' });
		expect(await listings.completeExternally(restricted, sold.id)).toMatchObject({
			status: 'COMPLETED'
		});
	});

	it('answers FORBIDDEN before RESTRICTED to someone who does not own the listing', async () => {
		const listing = await listings.create(owner, body([{ id: upload(owner.id).id }]));

		expect(
			await failure(listings.update(restricted, listing.id, body(listing.images), 1))
		).toMatchObject({ code: 'FORBIDDEN' });
	});

	it('lets a suspended account (scope ALL) still remove and complete its listings', async () => {
		const suspended = principalOf(app.users.add({ email: 'choi@kaist.ac.kr' }));
		const listing = await listings.create(suspended, body([{ id: upload(suspended.id).id }]));
		const sold = await listings.create(suspended, body([{ id: upload(suspended.id).id }]));
		app.restrictions.add(suspended.id, { scope: 'ALL', reason: 'Fraud' });
		await app.get(RestrictionPolicy).restrictionsChanged(suspended.id);

		expect(
			await failure(listings.create(suspended, body([{ id: upload(suspended.id).id }])))
		).toMatchObject({ code: 'RESTRICTED' });
		expect(await listings.remove(suspended, listing.id)).toMatchObject({ status: 'REMOVED' });
		expect(await listings.completeExternally(suspended, sold.id)).toMatchObject({
			status: 'COMPLETED'
		});
	});
});

describe('BR-05: a removed listing is shown only to its owner and administrators', () => {
	it('keeps a removed listing readable by its owner and an administrator', async () => {
		const listing = await listings.create(owner, body([{ id: upload(owner.id).id }]));
		await listings.remove(owner, listing.id);

		expect((await listings.get(owner, listing.id)).status).toBe('REMOVED');
		expect((await listings.get(admin, listing.id)).status).toBe('REMOVED');
	});

	it('keeps a completed listing readable by everyone', async () => {
		const listing = await listings.create(owner, body([{ id: upload(owner.id).id }]));
		await listings.completeExternally(owner, listing.id);

		expect((await listings.get(other, listing.id)).status).toBe('COMPLETED');
	});
});

class RecordingHooks extends ListingLifecycleHooks {
	readonly calls: string[] = [];
	agreed = false;
	failRemoval = false;

	async onListingRemoved(listing: ListingRecord, cause: ListingRemovalCause) {
		this.calls.push(`removed ${listing.status} by ${cause}`);
		if (this.failRemoval) throw new Error('The bound hooks failed');
	}

	async hasAgreedTransaction() {
		return this.agreed;
	}

	async onListingCompletedExternally(listing: ListingRecord) {
		this.calls.push(`completed ${listing.status}`);
	}
}

describe('SDD 5.8.1: other modules follow listing changes through the lifecycle hooks', () => {
	// Every test above ran with the default (no-op) hooks. Once bound, these stay bound.
	const hooks = new RecordingHooks();

	beforeAll(() => {
		app.get(ListingLifecycle).bind(hooks);
	});

	it('tells the bound hooks about each removal and External Completion', async () => {
		const a = await listings.create(owner, body([{ id: upload(owner.id).id }]));
		const b = await listings.create(owner, body([{ id: upload(owner.id).id }]));
		const c = await listings.create(owner, body([{ id: upload(owner.id).id }]));

		await listings.remove(owner, a.id);
		await state.removeByAdmin(b.id, admin);
		await listings.completeExternally(owner, c.id);

		expect(hooks.calls).toEqual([
			'removed REMOVED by OWNER',
			'removed REMOVED by ADMIN',
			'completed COMPLETED'
		]);
	});

	it('rolls the removal back when a hook fails, and announces nothing', async () => {
		const listing = await listings.create(owner, body([{ id: upload(owner.id).id }]));
		app.events.length = 0;
		hooks.failRemoval = true;

		await expect(listings.remove(owner, listing.id)).rejects.toThrow('The bound hooks failed');
		hooks.failRemoval = false;

		expect(row(listing.id)).toMatchObject({ status: 'AVAILABLE', version: 1 });
		expect(app.database.auditLog.find({ targetId: listing.id })).toBeUndefined();
		expect(app.events).toEqual([]);
	});

	it('refuses an External Completion while an exchange is agreed', async () => {
		const listing = await listings.create(owner, body([{ id: upload(owner.id).id }]));
		hooks.agreed = true;

		expect(await failure(listings.completeExternally(owner, listing.id))).toMatchObject({
			code: 'CONFLICT',
			message: 'This listing is reserved. Complete or cancel the exchange instead.'
		});
		hooks.agreed = false;
		expect(row(listing.id)).toMatchObject({ status: 'AVAILABLE', version: 1 });
	});

	it('accepts one binding only', () => {
		expect(() => app.get(ListingLifecycle).bind(new RecordingHooks())).toThrow(
			'ListingLifecycleHooks are already bound'
		);
	});
});
