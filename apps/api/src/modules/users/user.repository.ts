/**
 * Repository port for users. A port is an abstract class: the type services depend on and the DI
 * token. It speaks in records (plain row objects from the generated Prisma types), never in Prisma
 * query arguments. Emails are always passed normalized (trimmed, lower-case).
 */
import type { Role, User } from '../../generated/prisma/client.js';

export type UserRecord = User;

export interface NewPendingUser {
	email: string;
	displayName: string;
	passwordHash: string;
}

export abstract class UserRepository {
	abstract findById(id: string): Promise<UserRecord | null>;
	abstract findByEmail(email: string): Promise<UserRecord | null>;
	abstract findManyByIds(ids: readonly string[]): Promise<UserRecord[]>;
	/** Throws Prisma's unique violation when the email already has an account. */
	abstract createPending(input: NewPendingUser): Promise<UserRecord>;
	/** PENDING → ACTIVE with `verifiedAt`. */
	abstract activate(id: string, verifiedAt: Date): Promise<UserRecord>;
	/** New password hash and `tokenVersion + 1` (ends every earlier session). */
	abstract replacePassword(id: string, passwordHash: string): Promise<UserRecord>;
	abstract setRole(id: string, role: Role): Promise<UserRecord>;
}
