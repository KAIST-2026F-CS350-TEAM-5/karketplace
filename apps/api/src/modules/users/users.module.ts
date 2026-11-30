import { Module } from '@nestjs/common';
import { AccountsService } from './accounts.service.js';
import { MeController } from './me.controller.js';
import { PrismaRestrictionRepository } from './prisma-restriction.repository.js';
import { PrismaUserRepository } from './prisma-user.repository.js';
import { RestrictionPolicy } from './restriction-policy.service.js';
import { RestrictionRepository } from './restriction.repository.js';
import { UserRepository } from './user.repository.js';
import { UsersService } from './users.service.js';

/**
 * Accounts and restrictions. Feature modules import this module for `UsersService` (summaries,
 * lookups) and `RestrictionPolicy` (scope checks). `AccountsService` is for auth and the CLI.
 */
@Module({
	controllers: [MeController],
	providers: [
		UsersService,
		AccountsService,
		RestrictionPolicy,
		{ provide: UserRepository, useClass: PrismaUserRepository },
		{ provide: RestrictionRepository, useClass: PrismaRestrictionRepository }
	],
	exports: [UsersService, AccountsService, RestrictionPolicy]
})
export class UsersModule {}
