import { Injectable } from '@nestjs/common';
import { rateLimited } from '../../common/errors/app-error.js';
import { RateLimiter } from '../../infrastructure/valkey/valkey-stores.js';
import { messages, type RateLimitRule } from './auth.policy.js';

/** Applies the budgets in `RATE_LIMITS` through the `RateLimiter` port. */
@Injectable()
export class AuthRateLimits {
	constructor(private readonly limiter: RateLimiter) {}

	/** Counts one hit on each rule; throws RATE_LIMITED (with `retryAfter`) if any is over budget. */
	async enforce(...hits: ReadonlyArray<readonly [RateLimitRule, string]>): Promise<void> {
		const wait = await this.check(...hits);
		if (wait !== null) throw rateLimited(messages.tooManyAttempts(wait), wait);
	}

	/** Like `enforce`, but returns the seconds to wait (or `null`) instead of throwing. */
	async check(...hits: ReadonlyArray<readonly [RateLimitRule, string]>): Promise<number | null> {
		const results = await Promise.all(
			hits.map(([rule, key]) => this.limiter.hit(rule.bucket, key, rule.limit, rule.windowSeconds))
		);
		let wait: number | null = null;
		for (const result of results) {
			if (!result.allowed) wait = Math.max(wait ?? 0, result.retryAfter);
		}
		return wait;
	}

	reset(rule: RateLimitRule, key: string): Promise<void> {
		return this.limiter.reset(rule.bucket, key);
	}
}
