/**
 * Ports for the Valkey-backed state (verification codes, token blacklist, restriction lookups,
 * plus job locks and rate limits) and their Valkey adapters. Each port is an abstract
 * class used as the DI token: `constructor(private readonly codes: VerificationCodeStore) {}`.
 *
 * Key layout (all prefixed `kp:`):
 *   code:<purpose>:<email>          code hash, EX = code TTL
 *   code:<purpose>:<email>:tries    attempts counted, same TTL
 *   code:<purpose>:<email>:cooldown resend cooldown
 *   bl:<jti>                        revoked token, EXAT = token exp
 *   restr:<userId>                  JSON of active restrictions, EX = ttl
 *   lock:<job>                      job lock token, PX = ttl
 *   rl:<bucket>:<key>               fixed-window counter
 */
import { Inject, Injectable } from '@nestjs/common';
import type { RestrictionScope } from '@karketplace/contracts';
import type { Valkey } from 'iovalkey';
import { randomUUID } from 'node:crypto';
import { VALKEY } from './valkey.providers.js';

const KEY_PREFIX = 'kp:';

/* ------------------------------------------------------------------ verification codes */

export type CodePurpose = 'verify' | 'reset';

export interface StoredCode {
	/** Whatever the auth service stored (a hash of the code, never the code itself). */
	codeHash: string;
	/** Attempts counted so far. */
	attempts: number;
}

/** Email verification and password-reset codes. */
export abstract class VerificationCodeStore {
	/**
	 * Start the resend cooldown for this address. Returns `null` when it was free (and is now
	 * taken), or the seconds left when a code was sent too recently.
	 */
	abstract claimCooldown(
		purpose: CodePurpose,
		email: string,
		seconds: number
	): Promise<number | null>;
	/** Store a new code (replacing any earlier one) and reset its attempts. */
	abstract save(
		purpose: CodePurpose,
		email: string,
		codeHash: string,
		ttlSeconds: number
	): Promise<void>;
	/** The outstanding code, or `null` when none or expired. */
	abstract get(purpose: CodePurpose, email: string): Promise<StoredCode | null>;
	/**
	 * Count one attempt at the outstanding code and return it with the attempts counted so far,
	 * this one included, in one atomic step: of many checks at once each gets its own number.
	 * `null` when there is no code.
	 */
	abstract countAttempt(purpose: CodePurpose, email: string): Promise<StoredCode | null>;
	/** Count one wrong attempt; returns the attempts used. */
	abstract recordFailure(purpose: CodePurpose, email: string): Promise<number>;
	/** Delete the code (used or spent). */
	abstract consume(purpose: CodePurpose, email: string): Promise<void>;
}

@Injectable()
export class ValkeyVerificationCodeStore extends VerificationCodeStore {
	constructor(@Inject(VALKEY) private readonly valkey: Valkey) {
		super();
	}

	private key(purpose: CodePurpose, email: string) {
		return `${KEY_PREFIX}code:${purpose}:${email}`;
	}

	async claimCooldown(
		purpose: CodePurpose,
		email: string,
		seconds: number
	): Promise<number | null> {
		const key = `${this.key(purpose, email)}:cooldown`;
		const ok = await this.valkey.set(key, '1', 'EX', seconds, 'NX');
		if (ok) return null;
		const ttl = await this.valkey.ttl(key);
		return ttl > 0 ? ttl : 1;
	}

	async save(
		purpose: CodePurpose,
		email: string,
		codeHash: string,
		ttlSeconds: number
	): Promise<void> {
		const key = this.key(purpose, email);
		await this.valkey.multi().set(key, codeHash, 'EX', ttlSeconds).del(`${key}:tries`).exec();
	}

	async get(purpose: CodePurpose, email: string): Promise<StoredCode | null> {
		const key = this.key(purpose, email);
		const [codeHash, tries] = await this.valkey.mget(key, `${key}:tries`);
		return codeHash ? { codeHash, attempts: Number(tries ?? 0) } : null;
	}

	async countAttempt(purpose: CodePurpose, email: string): Promise<StoredCode | null> {
		const key = this.key(purpose, email);
		const [[, codeHash], [, attempts], [, ttl]] = (await this.valkey
			.multi()
			.get(key)
			.incr(`${key}:tries`)
			.ttl(key)
			.exec()) as [[unknown, string | null], [unknown, number], [unknown, number]];
		if (attempts === 1) await this.valkey.expire(`${key}:tries`, ttl > 0 ? ttl : 60);
		return codeHash ? { codeHash, attempts } : null;
	}

	async recordFailure(purpose: CodePurpose, email: string): Promise<number> {
		const key = this.key(purpose, email);
		const attempts = await this.valkey.incr(`${key}:tries`);
		if (attempts === 1) {
			const ttl = await this.valkey.ttl(key);
			await this.valkey.expire(`${key}:tries`, ttl > 0 ? ttl : 60);
		}
		return attempts;
	}

	async consume(purpose: CodePurpose, email: string): Promise<void> {
		const key = this.key(purpose, email);
		await this.valkey.del(key, `${key}:tries`);
	}
}

/* ------------------------------------------------------------------ token blacklist */

/** Revoked session tokens (logout), kept until the token would have expired. */
export abstract class TokenBlacklist {
	/** `expiresAt`: the token's `exp` in seconds since the epoch. */
	abstract revoke(jti: string, expiresAt: number): Promise<void>;
	abstract isRevoked(jti: string): Promise<boolean>;
}

@Injectable()
export class ValkeyTokenBlacklist extends TokenBlacklist {
	constructor(@Inject(VALKEY) private readonly valkey: Valkey) {
		super();
	}

	async revoke(jti: string, expiresAt: number): Promise<void> {
		if (expiresAt * 1000 <= Date.now()) return;
		await this.valkey.set(`${KEY_PREFIX}bl:${jti}`, '1', 'EXAT', expiresAt);
	}

	async isRevoked(jti: string): Promise<boolean> {
		return (await this.valkey.exists(`${KEY_PREFIX}bl:${jti}`)) === 1;
	}
}

/* ------------------------------------------------------------------ restriction lookups */

export interface CachedRestriction {
	id: string;
	scope: RestrictionScope;
	reason: string;
	startsAt: string;
	endsAt: string | null;
	createdBy: string;
	reportId: string | null;
}

/**
 * Cache of a user's active restrictions, read on every guarded action. Postgres stays the source
 * of truth: on a miss (`null`) load from the database and `set`; `invalidate` after any change.
 * Callers still compare `endsAt` with the current time.
 */
export abstract class RestrictionCache {
	abstract get(userId: string): Promise<CachedRestriction[] | null>;
	abstract set(
		userId: string,
		restrictions: CachedRestriction[],
		ttlSeconds: number
	): Promise<void>;
	abstract invalidate(userId: string): Promise<void>;
}

@Injectable()
export class ValkeyRestrictionCache extends RestrictionCache {
	constructor(@Inject(VALKEY) private readonly valkey: Valkey) {
		super();
	}

	async get(userId: string): Promise<CachedRestriction[] | null> {
		const raw = await this.valkey.get(`${KEY_PREFIX}restr:${userId}`);
		return raw ? (JSON.parse(raw) as CachedRestriction[]) : null;
	}

	async set(userId: string, restrictions: CachedRestriction[], ttlSeconds: number): Promise<void> {
		await this.valkey.set(
			`${KEY_PREFIX}restr:${userId}`,
			JSON.stringify(restrictions),
			'EX',
			Math.max(1, ttlSeconds)
		);
	}

	async invalidate(userId: string): Promise<void> {
		await this.valkey.del(`${KEY_PREFIX}restr:${userId}`);
	}
}

/* ------------------------------------------------------------------ job lock */

/** One runner per scheduled job across replicas. */
export abstract class JobLock {
	/**
	 * Run `fn` if no other replica holds the lock; returns `false` when skipped. The lock expires
	 * after `ttlMs` even if the process dies.
	 */
	abstract runExclusive(job: string, ttlMs: number, fn: () => Promise<void>): Promise<boolean>;
}

@Injectable()
export class ValkeyJobLock extends JobLock {
	constructor(@Inject(VALKEY) private readonly valkey: Valkey) {
		super();
	}

	async runExclusive(job: string, ttlMs: number, fn: () => Promise<void>): Promise<boolean> {
		const key = `${KEY_PREFIX}lock:${job}`;
		const token = randomUUID();
		if (!(await this.valkey.set(key, token, 'PX', ttlMs, 'NX'))) return false;
		try {
			await fn();
		} finally {
			// Valkey >= 9: delete only if we still own it.
			await this.valkey.call('DELIFEQ', key, token);
		}
		return true;
	}
}

/* ------------------------------------------------------------------ rate limiter */

export type RateLimitResult = { allowed: true } | { allowed: false; retryAfter: number };

/** Fixed-window counters (sign-ups, logins, resends per address or IP). */
export abstract class RateLimiter {
	/** Count one hit on `bucket`/`key`; refuse when more than `limit` in `windowSeconds`. */
	abstract hit(
		bucket: string,
		key: string,
		limit: number,
		windowSeconds: number
	): Promise<RateLimitResult>;
	abstract reset(bucket: string, key: string): Promise<void>;
}

@Injectable()
export class ValkeyRateLimiter extends RateLimiter {
	constructor(@Inject(VALKEY) private readonly valkey: Valkey) {
		super();
	}

	async hit(
		bucket: string,
		key: string,
		limit: number,
		windowSeconds: number
	): Promise<RateLimitResult> {
		const name = `${KEY_PREFIX}rl:${bucket}:${key}`;
		const [[, count], [, ttl]] = (await this.valkey.multi().incr(name).ttl(name).exec()) as [
			[unknown, number],
			[unknown, number]
		];
		if (ttl < 0) await this.valkey.expire(name, windowSeconds);
		if (count <= limit) return { allowed: true };
		return { allowed: false, retryAfter: ttl > 0 ? ttl : windowSeconds };
	}

	async reset(bucket: string, key: string): Promise<void> {
		await this.valkey.del(`${KEY_PREFIX}rl:${bucket}:${key}`);
	}
}
