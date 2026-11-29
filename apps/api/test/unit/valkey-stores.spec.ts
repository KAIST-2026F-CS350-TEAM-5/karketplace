import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
	ValkeyJobLock,
	ValkeyRateLimiter,
	ValkeyRestrictionCache,
	ValkeyTokenBlacklist,
	ValkeyVerificationCodeStore,
	type CachedRestriction
} from '../../src/infrastructure/valkey/valkey-stores.js';
import { FakeValkey } from './support/fake-valkey.js';

let valkey: FakeValkey;

beforeEach(() => {
	valkey = new FakeValkey();
});

describe('FR-AUTH-06: a new code can be requested only after the resend interval', () => {
	it('takes the cooldown when it is free and reports the seconds left otherwise', async () => {
		const codes = new ValkeyVerificationCodeStore(valkey.client);

		expect(await codes.claimCooldown('verify', 'a@kaist.ac.kr', 60)).toBeNull();
		valkey.advance(15_000);
		expect(await codes.claimCooldown('verify', 'a@kaist.ac.kr', 60)).toBe(45);
		expect(await codes.claimCooldown('reset', 'a@kaist.ac.kr', 60)).toBeNull();
		expect(await codes.claimCooldown('verify', 'b@kaist.ac.kr', 60)).toBeNull();
		valkey.advance(45_000);
		expect(await codes.claimCooldown('verify', 'a@kaist.ac.kr', 60)).toBeNull();
	});
});

describe('FR-AUTH-05: a code expires and counts wrong attempts', () => {
	it('keeps the stored hash until it expires', async () => {
		const codes = new ValkeyVerificationCodeStore(valkey.client);

		await codes.save('verify', 'a@kaist.ac.kr', 'hash-1', 600);

		expect(await codes.get('verify', 'a@kaist.ac.kr')).toEqual({ codeHash: 'hash-1', attempts: 0 });
		valkey.advance(600_000);
		expect(await codes.get('verify', 'a@kaist.ac.kr')).toBeNull();
	});

	it('counts wrong attempts, and a new code starts again from zero', async () => {
		const codes = new ValkeyVerificationCodeStore(valkey.client);
		await codes.save('verify', 'a@kaist.ac.kr', 'hash-1', 600);

		expect(await codes.recordFailure('verify', 'a@kaist.ac.kr')).toBe(1);
		expect(await codes.recordFailure('verify', 'a@kaist.ac.kr')).toBe(2);
		expect(await codes.get('verify', 'a@kaist.ac.kr')).toEqual({ codeHash: 'hash-1', attempts: 2 });

		await codes.save('verify', 'a@kaist.ac.kr', 'hash-2', 600);
		expect(await codes.get('verify', 'a@kaist.ac.kr')).toEqual({ codeHash: 'hash-2', attempts: 0 });
	});

	it('lets the attempt counter expire with the code', async () => {
		const codes = new ValkeyVerificationCodeStore(valkey.client);
		await codes.save('reset', 'a@kaist.ac.kr', 'hash-1', 600);
		valkey.advance(500_000);
		await codes.recordFailure('reset', 'a@kaist.ac.kr');

		valkey.advance(100_000);

		expect(valkey.keys()).toEqual([]);
	});

	it('numbers each check of a code, also checks at once, and lets the count expire with it', async () => {
		const codes = new ValkeyVerificationCodeStore(valkey.client);
		await codes.save('verify', 'a@kaist.ac.kr', 'hash-1', 600);

		const checks = await Promise.all(
			Array.from({ length: 3 }, () => codes.countAttempt('verify', 'a@kaist.ac.kr'))
		);

		expect(checks.map((c) => c?.attempts).sort()).toEqual([1, 2, 3]);
		expect(checks.every((c) => c?.codeHash === 'hash-1')).toBe(true);
		valkey.advance(600_000);
		expect(await codes.countAttempt('verify', 'a@kaist.ac.kr')).toBeNull();
		valkey.advance(60_000);
		expect(valkey.keys()).toEqual([]);
	});

	it('deletes a used code and its attempts', async () => {
		const codes = new ValkeyVerificationCodeStore(valkey.client);
		await codes.save('verify', 'a@kaist.ac.kr', 'hash-1', 600);
		await codes.recordFailure('verify', 'a@kaist.ac.kr');

		await codes.consume('verify', 'a@kaist.ac.kr');

		expect(await codes.get('verify', 'a@kaist.ac.kr')).toBeNull();
		expect(valkey.keys()).toEqual([]);
	});
});

describe('FR-AUTH-08: a signed-out token stays revoked until it would have expired', () => {
	it('revokes a token until its expiry', async () => {
		const blacklist = new ValkeyTokenBlacklist(valkey.client);
		const exp = Math.floor(valkey.now / 1000) + 3600;

		await blacklist.revoke('jti-1', exp);

		expect(await blacklist.isRevoked('jti-1')).toBe(true);
		expect(await blacklist.isRevoked('jti-2')).toBe(false);
		valkey.advance(3600_000);
		expect(await blacklist.isRevoked('jti-1')).toBe(false);
	});

	it('stores nothing for a token that has already expired', async () => {
		const blacklist = new ValkeyTokenBlacklist(valkey.client);

		await blacklist.revoke('jti-1', Math.floor(Date.now() / 1000) - 1);

		expect(valkey.keys()).toEqual([]);
	});
});

describe('BR-10: restriction lookups are cached and invalidated', () => {
	const restriction: CachedRestriction = {
		id: 'restriction-1',
		scope: 'POST_CONTENT',
		reason: 'Spam listings',
		startsAt: '2026-11-28T03:00:00.000Z',
		endsAt: null,
		createdBy: 'admin-1',
		reportId: null
	};

	it('returns what was cached, a miss as null, and nothing after invalidation', async () => {
		const cache = new ValkeyRestrictionCache(valkey.client);

		expect(await cache.get('user-1')).toBeNull();
		await cache.set('user-1', [restriction], 300);
		expect(await cache.get('user-1')).toEqual([restriction]);
		await cache.set('user-2', [], 300);
		expect(await cache.get('user-2')).toEqual([]);

		await cache.invalidate('user-1');
		expect(await cache.get('user-1')).toBeNull();
	});

	it('forgets an entry after its time to live', async () => {
		const cache = new ValkeyRestrictionCache(valkey.client);
		await cache.set('user-1', [restriction], 300);

		valkey.advance(300_000);

		expect(await cache.get('user-1')).toBeNull();
	});
});

describe('NFR-QUAL-07: a scheduled job runs on one replica at a time', () => {
	it('skips the run while another replica holds the lock', async () => {
		const replicaA = new ValkeyJobLock(valkey.client);
		const replicaB = new ValkeyJobLock(valkey.client);
		const runs: string[] = [];

		const ranA = await replicaA.runExclusive('request-expiry', 60_000, async () => {
			runs.push('A');
			expect(
				await replicaB.runExclusive('request-expiry', 60_000, async () => {
					runs.push('B');
				})
			).toBe(false);
		});

		expect(ranA).toBe(true);
		expect(runs).toEqual(['A']);
	});

	it('releases the lock after the run, also when the run fails', async () => {
		const lock = new ValkeyJobLock(valkey.client);

		await expect(
			lock.runExclusive('image-cleanup', 60_000, async () => {
				throw new Error('storage unavailable');
			})
		).rejects.toThrow('storage unavailable');

		expect(valkey.keys()).toEqual([]);
		expect(await lock.runExclusive('image-cleanup', 60_000, async () => {})).toBe(true);
	});

	it('does not release a lock another replica took after this one expired', async () => {
		const slow = new ValkeyJobLock(valkey.client);
		const other = new ValkeyJobLock(valkey.client);
		const third = new ValkeyJobLock(valkey.client);
		let finishOther: (() => void) | undefined;
		let otherRun: Promise<boolean> | undefined;

		await slow.runExclusive('review-purge', 1_000, async () => {
			valkey.advance(1_000); // this run outlives its lock; another replica takes over
			otherRun = other.runExclusive(
				'review-purge',
				60_000,
				() => new Promise<void>((resolve) => (finishOther = resolve))
			);
			await vi.waitFor(() => expect(finishOther).toBeDefined());
		});

		expect(await third.runExclusive('review-purge', 60_000, async () => {})).toBe(false);
		finishOther!();
		expect(await otherRun).toBe(true);
		expect(await third.runExclusive('review-purge', 60_000, async () => {})).toBe(true);
	});
});

describe('NFR-SEC-01: rate limits count hits in a fixed window', () => {
	it('allows up to the limit, then refuses with the seconds left in the window', async () => {
		const limiter = new ValkeyRateLimiter(valkey.client);
		const hit = () => limiter.hit('login', '10.0.0.1', 3, 60);

		expect(await hit()).toEqual({ allowed: true });
		expect(await hit()).toEqual({ allowed: true });
		expect(await hit()).toEqual({ allowed: true });
		valkey.advance(20_000);
		expect(await hit()).toEqual({ allowed: false, retryAfter: 40 });
	});

	it('starts a new window once the old one has passed', async () => {
		const limiter = new ValkeyRateLimiter(valkey.client);
		await limiter.hit('login', '10.0.0.1', 1, 60);
		expect(await limiter.hit('login', '10.0.0.1', 1, 60)).toMatchObject({ allowed: false });

		valkey.advance(60_000);

		expect(await limiter.hit('login', '10.0.0.1', 1, 60)).toEqual({ allowed: true });
	});

	it('counts each bucket and key separately, and reset clears one', async () => {
		const limiter = new ValkeyRateLimiter(valkey.client);
		await limiter.hit('login', '10.0.0.1', 1, 60);

		expect(await limiter.hit('login', '10.0.0.2', 1, 60)).toEqual({ allowed: true });
		expect(await limiter.hit('register', '10.0.0.1', 1, 60)).toEqual({ allowed: true });
		await limiter.reset('login', '10.0.0.1');
		expect(await limiter.hit('login', '10.0.0.1', 1, 60)).toEqual({ allowed: true });
	});
});
