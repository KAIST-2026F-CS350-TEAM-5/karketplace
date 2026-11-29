import { randomUUID } from 'node:crypto';
import { EncryptJWT } from 'jose';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { JoseSessionTokens, SESSION_TTL_SECONDS } from '../../src/modules/auth/session-token.js';
import { testConfig } from './support/http-app.js';

const config = testConfig();
const tokens = new JoseSessionTokens(config);
const userId = randomUUID();

afterEach(() => {
	vi.useRealTimers();
});

/** A token encrypted with the API's key but with claims of our choosing. */
function forge(claims: Record<string, unknown>, issuer = 'karketplace-api') {
	const iat = Math.floor(Date.now() / 1000);
	return new EncryptJWT({ ver: 1, ...claims })
		.setProtectedHeader({ alg: 'dir', enc: 'A256GCM' })
		.setSubject(String(claims.sub ?? userId))
		.setJti(randomUUID())
		.setIssuedAt(iat)
		.setExpirationTime(iat + 60)
		.setIssuer(issuer)
		.setAudience('karketplace-web')
		.encrypt(config.jweSecret);
}

describe('NFR-SEC-01: the session token is an encrypted JWE that only this API can read', () => {
	it('reads back what it issued: user, token id, version and a 30-day expiry', async () => {
		const { token, claims } = await tokens.issue(userId, 3);

		expect(await tokens.read(token)).toEqual(claims);
		expect(claims).toMatchObject({ sub: userId, ver: 3 });
		expect(claims.jti).toMatch(/^[0-9a-f-]{36}$/);
		expect(claims.exp - claims.iat).toBe(30 * 24 * 60 * 60);
		expect(SESSION_TTL_SECONDS).toBe(2_592_000);
	});

	it('gives every sign-in its own token id', async () => {
		const first = await tokens.issue(userId, 1);
		const second = await tokens.issue(userId, 1);

		expect(first.claims.jti).not.toBe(second.claims.jti);
	});

	it('does not carry the claims in readable form', async () => {
		const { token } = await tokens.issue(userId, 1);
		const parts = token.split('.');

		expect(parts).toHaveLength(5);
		const readable = parts.map((part) => Buffer.from(part, 'base64url').toString('latin1')).join();
		expect(readable).not.toContain(userId);
		expect(readable).not.toContain('karketplace-web');
	});

	it('refuses a token whose ciphertext or tag was changed', async () => {
		const { token } = await tokens.issue(userId, 1);
		const parts = token.split('.');
		const flip = (part: string) => {
			const bytes = Buffer.from(part, 'base64url');
			bytes[0] = (bytes[0] ?? 0) ^ 1;
			return bytes.toString('base64url');
		};

		const tamperedCiphertext = [...parts.slice(0, 3), flip(parts[3]!), parts[4]].join('.');
		const tamperedTag = [...parts.slice(0, 4), flip(parts[4]!)].join('.');
		expect(await tokens.read(tamperedCiphertext)).toBeNull();
		expect(await tokens.read(tamperedTag)).toBeNull();
	});

	it('refuses a token encrypted with another key', async () => {
		const other = new JoseSessionTokens(
			testConfig({ JWE_SECRET: 'BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB' })
		);
		const { token } = await other.issue(userId, 1);

		expect(await tokens.read(token)).toBeNull();
	});

	it('refuses a token after its 30 days', async () => {
		vi.useFakeTimers({ toFake: ['Date'] });
		vi.setSystemTime(new Date('2026-10-01T00:00:00Z'));
		const { token } = await tokens.issue(userId, 1);

		vi.setSystemTime(new Date('2026-10-30T23:59:00Z'));
		expect(await tokens.read(token)).not.toBeNull();
		vi.setSystemTime(new Date('2026-10-31T00:00:01Z'));
		expect(await tokens.read(token)).toBeNull();
	});

	it('refuses anything else: garbage, an oversized value, foreign or incomplete claims', async () => {
		expect(await tokens.read('')).toBeNull();
		expect(await tokens.read('not-a-token')).toBeNull();
		expect(await tokens.read('a'.repeat(5000))).toBeNull();
		expect(await tokens.read(await forge({}, 'someone-else'))).toBeNull();
		expect(await tokens.read(await forge({ ver: 'one' }))).toBeNull();
		expect(await tokens.read(await forge({ ver: 1.5 }))).toBeNull();
		expect(await tokens.read(await forge({ sub: 'admin' }))).toBeNull();
		expect(await tokens.read(await forge({}))).not.toBeNull();
	});
});
