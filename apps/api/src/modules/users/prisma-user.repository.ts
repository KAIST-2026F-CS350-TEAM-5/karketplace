import { Injectable } from '@nestjs/common';
import { PrismaRepository } from '../../common/persistence/prisma-repository.js';
import type { Role } from '../../generated/prisma/client.js';
import { UserRepository, type NewPendingUser, type UserRecord } from './user.repository.js';

/** Adapter: `this.db` joins the caller's `@Transactional()` transaction when there is one. */
@Injectable()
export class PrismaUserRepository extends PrismaRepository implements UserRepository {
	findById(id: string): Promise<UserRecord | null> {
		return this.db.user.findUnique({ where: { id } });
	}

	findByEmail(email: string): Promise<UserRecord | null> {
		return this.db.user.findUnique({ where: { email } });
	}

	findManyByIds(ids: readonly string[]): Promise<UserRecord[]> {
		if (ids.length === 0) return Promise.resolve([]);
		return this.db.user.findMany({ where: { id: { in: [...new Set(ids)] } } });
	}

	createPending(input: NewPendingUser): Promise<UserRecord> {
		return this.db.user.create({
			data: { ...input, role: 'STUDENT', status: 'PENDING' }
		});
	}

	activate(id: string, verifiedAt: Date): Promise<UserRecord> {
		return this.db.user.update({ where: { id }, data: { status: 'ACTIVE', verifiedAt } });
	}

	replacePassword(id: string, passwordHash: string): Promise<UserRecord> {
		return this.db.user.update({
			where: { id },
			data: { passwordHash, tokenVersion: { increment: 1 } }
		});
	}

	setRole(id: string, role: Role): Promise<UserRecord> {
		return this.db.user.update({ where: { id }, data: { role } });
	}
}
