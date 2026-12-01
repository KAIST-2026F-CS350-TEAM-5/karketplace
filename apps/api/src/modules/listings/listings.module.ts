import { Module } from '@nestjs/common';
import { ImagesModule } from '../images/images.module.js';
import { UsersModule } from '../users/users.module.js';
import { ListingLifecycle } from './listing-lifecycle.hooks.js';
import { ListingStateService } from './listing-state.service.js';
import { ListingRepository } from './listing.repository.js';
import { ListingsController } from './listings.controller.js';
import { ListingsService } from './listings.service.js';
import { PrismaListingRepository } from './prisma-listing.repository.js';

/**
 * Listings: browse, read, create, edit, remove, External Completion. Exports:
 * - `ListingStateService`: also the status changes no route makes yet, for the system
 *   (`reserve`, `release`, `complete`) and an administrator (`removeByAdmin`).
 * - `ListingLifecycle`: where a module that keeps records tied to a listing binds its
 *   `ListingLifecycleHooks`; until one does, the no-op hooks answer.
 */
@Module({
	imports: [UsersModule, ImagesModule],
	controllers: [ListingsController],
	providers: [
		ListingsService,
		ListingStateService,
		ListingLifecycle,
		{ provide: ListingRepository, useClass: PrismaListingRepository }
	],
	exports: [ListingsService, ListingStateService, ListingLifecycle]
})
export class ListingsModule {}
