/**
 * Password hashing port and its bcrypt adapter (`bcryptjs`, pure JS, cost 12). bcrypt reads only
 * 72 bytes; the contract schemas already refuse longer passwords, and the adapter refuses them
 * again so a caller that skipped the schema cannot create a hash that ignores the tail.
 */
import { Injectable } from '@nestjs/common';
import { PASSWORD_MAX_BYTES } from '@karketplace/contracts';
import bcrypt from 'bcryptjs';

export abstract class PasswordHasher {
	abstract hash(password: string): Promise<string>;
	abstract verify(password: string, hash: string): Promise<boolean>;
	/** Spend the same time as `verify` for an unknown account (no timing hint about emails). */
	abstract verifyDummy(password: string): Promise<false>;
}

const COST = 12;

@Injectable()
export class BcryptPasswordHasher extends PasswordHasher {
	private dummy: Promise<string> | undefined;

	async hash(password: string): Promise<string> {
		if (Buffer.byteLength(password, 'utf8') > PASSWORD_MAX_BYTES) {
			throw new Error(`Password longer than ${PASSWORD_MAX_BYTES} bytes reached the hasher`);
		}
		return bcrypt.hash(password, COST);
	}

	async verify(password: string, hash: string): Promise<boolean> {
		if (Buffer.byteLength(password, 'utf8') > PASSWORD_MAX_BYTES) return false;
		return bcrypt.compare(password, hash);
	}

	async verifyDummy(password: string): Promise<false> {
		this.dummy ??= bcrypt.hash('karketplace-dummy-password', COST);
		await bcrypt.compare(password.slice(0, PASSWORD_MAX_BYTES), await this.dummy);
		return false;
	}
}
