/**
 * Base class of every Prisma repository (the adapter side of a repository port).
 *
 *   export abstract class ListingRepository {                    // port, in the feature module
 *     abstract findById(id: string): Promise<ListingRecord | null>;
 *   }
 *   @Injectable()
 *   export class PrismaListingRepository extends PrismaRepository implements ListingRepository {
 *     findById(id: string) { return this.db.listing.findUnique({ where: { id } }); }
 *   }
 *   // module: providers: [{ provide: ListingRepository, useClass: PrismaListingRepository }]
 *
 * `this.db` is the transaction client while a `@Transactional()` service method is running and
 * the plain client otherwise, so repositories never take a `tx` parameter.
 */
import { Injectable } from '@nestjs/common';
import type { TransactionalAdapterPrisma } from '@nestjs-cls/transactional-adapter-prisma';
import { TransactionHost } from '@nestjs-cls/transactional';
import type { PrismaService } from './prisma.service.js';

export type PrismaTx = TransactionalAdapterPrisma<PrismaService>;

@Injectable()
export abstract class PrismaRepository {
	constructor(protected readonly txHost: TransactionHost<PrismaTx>) {}

	protected get db() {
		return this.txHost.tx;
	}
}
