import { Injectable } from '@nestjs/common';
import { PrismaRepository } from '../../common/persistence/prisma-repository.js';
import { RestrictionRepository, type RestrictionRecord } from './restriction.repository.js';

@Injectable()
export class PrismaRestrictionRepository extends PrismaRepository implements RestrictionRepository {
	findUnexpired(userId: string, now: Date): Promise<RestrictionRecord[]> {
		return this.db.userRestriction.findMany({
			where: { userId, revokedAt: null, OR: [{ endsAt: null }, { endsAt: { gt: now } }] },
			orderBy: [{ startsAt: 'asc' }, { id: 'asc' }]
		});
	}
}
