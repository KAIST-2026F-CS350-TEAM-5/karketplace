import { Module } from '@nestjs/common';
import { UsersModule } from '../users/users.module.js';
import { ItemRequestRepository } from './item-request.repository.js';
import { PrismaItemRequestRepository } from './prisma-item-request.repository.js';
import { RequestStateService } from './request-state.service.js';
import { RequestsController } from './requests.controller.js';
import { RequestsService } from './requests.service.js';

/**
 * Item requests: the board, read, post, edit, fulfill, cancel, remove. Exports
 * `RequestStateService`, whose `removeByAdmin` (an administrator's removal) and `expireOverdue`
 * (closing requests past their deadline) have no route of their own.
 */
@Module({
	imports: [UsersModule],
	controllers: [RequestsController],
	providers: [
		RequestsService,
		RequestStateService,
		{ provide: ItemRequestRepository, useClass: PrismaItemRequestRepository }
	],
	exports: [RequestsService, RequestStateService]
})
export class RequestsModule {}
