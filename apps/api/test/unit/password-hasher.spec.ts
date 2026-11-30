import { beforeAll, describe, expect, it } from 'vitest';
import { BcryptPasswordHasher } from '../../src/modules/auth/password-hasher.js';

const hasher = new BcryptPasswordHasher();
const password = 'correct horse battery';
let stored: string;

beforeAll(async () => {
	stored = await hasher.hash(password);
}, 30_000);

describe('NFR-SEC-01: passwords are stored only as bcrypt hashes', () => {
	it('stores a salted cost-12 bcrypt hash, never the password', async () => {
		expect(stored).toMatch(/^\$2[aby]\$12\$/);
		expect(stored).not.toContain(password);
		expect(await hasher.hash(password)).not.toBe(stored);
	}, 30_000);

	it('accepts the right password and refuses any other', async () => {
		expect(await hasher.verify(password, stored)).toBe(true);
		expect(await hasher.verify('correct horse battery ', stored)).toBe(false);
		expect(await hasher.verify('Correct horse battery', stored)).toBe(false);
	}, 30_000);

	it('refuses to hash more than 72 bytes and never matches such a password', async () => {
		const exactly72 = 'p'.repeat(72);
		const stored72 = await hasher.hash(exactly72);

		await expect(hasher.hash('가'.repeat(25))).rejects.toThrow(/72 bytes/);
		expect(await hasher.verify(exactly72, stored72)).toBe(true);
		// bcrypt alone would compare only the first 72 bytes and match.
		expect(await hasher.verify(`${exactly72}tail`, stored72)).toBe(false);
	}, 30_000);

	it('spends a comparison on an unknown account and still answers no', async () => {
		expect(await hasher.verifyDummy(password)).toBe(false);
	}, 30_000);
});
