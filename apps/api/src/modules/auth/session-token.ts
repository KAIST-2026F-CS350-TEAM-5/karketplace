/**
 * Session tokens: a JWE (`dir` + `A256GCM`, key `JWE_SECRET`) carrying `sub`, `jti`, `iat`, `exp`
 * and `ver` (the user's `tokenVersion` when issued). 30 days, never renewed (no refresh token).
 * The token only says who it was issued to; `SessionService.authenticate` decides whether it still
 * counts (blacklist, account state, version).
 */
import { Inject, Injectable } from '@nestjs/common';
import { SESSION_TTL_DAYS } from '@karketplace/contracts';
import { EncryptJWT, jwtDecrypt } from 'jose';
import { randomUUID } from 'node:crypto';
import { APP_CONFIG, type AppConfig } from '../../config/config.schema.js';

export interface SessionClaims {
	/** User id. */
	sub: string;
	jti: string;
	/** Seconds since the epoch. */
	iat: number;
	exp: number;
	/** `User.tokenVersion` at issue. */
	ver: number;
}

export interface IssuedToken {
	token: string;
	claims: SessionClaims;
}

export const SESSION_TTL_SECONDS = SESSION_TTL_DAYS * 24 * 60 * 60;

/** Port. */
export abstract class SessionTokens {
	abstract issue(userId: string, tokenVersion: number): Promise<IssuedToken>;
	/** The claims, or `null` for anything that is not a valid, unexpired token of ours. */
	abstract read(token: string): Promise<SessionClaims | null>;
}

const ISSUER = 'karketplace-api';
const AUDIENCE = 'karketplace-web';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** A JWE compact token of ours is ~300 characters; refuse to decrypt anything absurd. */
const MAX_TOKEN_LENGTH = 2048;

@Injectable()
export class JoseSessionTokens extends SessionTokens {
	private readonly key: Uint8Array;

	constructor(@Inject(APP_CONFIG) config: AppConfig) {
		super();
		this.key = config.jweSecret;
	}

	async issue(userId: string, tokenVersion: number): Promise<IssuedToken> {
		const jti = randomUUID();
		const iat = Math.floor(Date.now() / 1000);
		const exp = iat + SESSION_TTL_SECONDS;
		const token = await new EncryptJWT({ ver: tokenVersion })
			.setProtectedHeader({ alg: 'dir', enc: 'A256GCM' })
			.setSubject(userId)
			.setJti(jti)
			.setIssuedAt(iat)
			.setExpirationTime(exp)
			.setIssuer(ISSUER)
			.setAudience(AUDIENCE)
			.encrypt(this.key);
		return { token, claims: { sub: userId, jti, iat, exp, ver: tokenVersion } };
	}

	async read(token: string): Promise<SessionClaims | null> {
		if (!token || token.length > MAX_TOKEN_LENGTH) return null;
		try {
			const { payload } = await jwtDecrypt(token, this.key, {
				keyManagementAlgorithms: ['dir'],
				contentEncryptionAlgorithms: ['A256GCM'],
				issuer: ISSUER,
				audience: AUDIENCE,
				requiredClaims: ['sub', 'jti', 'iat', 'exp', 'ver']
			});
			const { sub, jti, iat, exp, ver } = payload;
			if (
				typeof sub !== 'string' ||
				!UUID.test(sub) ||
				typeof jti !== 'string' ||
				!UUID.test(jti) ||
				typeof iat !== 'number' ||
				typeof exp !== 'number' ||
				typeof ver !== 'number' ||
				!Number.isInteger(ver)
			) {
				return null;
			}
			return { sub: sub.toLowerCase(), jti, iat, exp, ver };
		} catch {
			// Wrong key, tampered, expired, wrong algorithm or claims: not a session.
			return null;
		}
	}
}
