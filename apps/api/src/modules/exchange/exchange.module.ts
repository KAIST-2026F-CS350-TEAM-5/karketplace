import { Module } from '@nestjs/common';
import { ConversationsModule } from '../conversations/conversations.module.js';
import { ListingsModule } from '../listings/listings.module.js';
import { RequestsModule } from '../requests/requests.module.js';
import { UsersModule } from '../users/users.module.js';
import { ActivityService } from './activity.service.js';
import { ExchangeConversationView, ExchangeListingHooks } from './exchange-bindings.js';
import { ExchangeCancellations } from './exchange-cancellations.js';
import { ExchangeOverdueService } from './exchange-overdue.service.js';
import { ExchangeQueryService } from './exchange-query.service.js';
import { ExchangeReviews } from './exchange-reviews.port.js';
import { ActivityController, ExchangeController } from './exchange.controller.js';
import { ExchangeService } from './exchange.service.js';
import {
	PrismaArrangementRepository,
	PrismaTransactionRepository
} from './prisma-transaction.repository.js';
import { ArrangementRepository, TransactionRepository } from './transaction.repository.js';

/**
 * Transactions and exchange arrangements, and My activity. Binds `ListingLifecycleHooks`
 * (listings) and `ConversationExchangeView` (conversations). Exports for other modules:
 * - `ExchangeQueryService`: `getForParticipant`, `transactionsOfUser`, `transactionsOfListing`,
 *   `detail` (participants only).
 * - `ExchangeOverdueService`: `cancelOverdue(now)` (jobs).
 * - `ExchangeReviews`: the reviews module binds its `ExchangeReviewsView` here.
 */
@Module({
	imports: [UsersModule, ListingsModule, RequestsModule, ConversationsModule],
	controllers: [ExchangeController, ActivityController],
	providers: [
		ExchangeService,
		ExchangeQueryService,
		ExchangeCancellations,
		ExchangeOverdueService,
		ActivityService,
		ExchangeReviews,
		ExchangeListingHooks,
		ExchangeConversationView,
		{ provide: TransactionRepository, useClass: PrismaTransactionRepository },
		{ provide: ArrangementRepository, useClass: PrismaArrangementRepository }
	],
	exports: [ExchangeQueryService, ExchangeOverdueService, ExchangeReviews]
})
export class ExchangeModule {}
