/** Load demo accounts and sample content into an explicitly selected evaluation database. */
import 'reflect-metadata';
import { Logger, Module, type INestApplicationContext } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import {
	ListingSchema,
	PASSWORD_MAX_BYTES,
	PASSWORD_MIN,
	RequestSchema,
	serviceToday
} from '@karketplace/contracts';
import * as v from 'valibot';
import type { Principal } from '../common/auth/auth.decorators.js';
import { CommonModule } from '../common/common.module.js';
import { ConfigModule } from '../config/config.module.js';
import { loadConfig } from '../config/config.schema.js';
import { InfrastructureModule } from '../infrastructure/infrastructure.module.js';
import { JobLock } from '../infrastructure/valkey/valkey-stores.js';
import { BcryptPasswordHasher, PasswordHasher } from '../modules/auth/password-hasher.js';
import { ConversationQueryService } from '../modules/conversations/conversation-query.service.js';
import { ConversationsModule } from '../modules/conversations/conversations.module.js';
import { ConversationsService } from '../modules/conversations/conversations.service.js';
import { MessageService } from '../modules/conversations/message.service.js';
import { ExchangeModule } from '../modules/exchange/exchange.module.js';
import { ImagesModule } from '../modules/images/images.module.js';
import { ImagesService } from '../modules/images/images.service.js';
import { ListingsModule } from '../modules/listings/listings.module.js';
import { ListingsService } from '../modules/listings/listings.service.js';
import { NotificationsModule } from '../modules/notifications/notifications.module.js';
import { RealtimeEventsModule } from '../modules/realtime/realtime-events.module.js';
import { RequestsModule } from '../modules/requests/requests.module.js';
import { RequestsService } from '../modules/requests/requests.service.js';
import { ReviewsModule } from '../modules/reviews/reviews.module.js';
import { AccountsService } from '../modules/users/accounts.service.js';
import type { UserRecord } from '../modules/users/user.repository.js';
import { UsersModule } from '../modules/users/users.module.js';
import { UsersService } from '../modules/users/users.service.js';
import {
	DEMO_LISTING_CHATS,
	DEMO_LISTINGS,
	DEMO_REQUEST_RESPONSES,
	DEMO_REQUESTS,
	DEMO_USERS,
	type DemoUser
} from './demo-data.js';
import { placeholderPng } from './placeholder-image.js';

@Module({
	imports: [
		ConfigModule,
		CommonModule,
		InfrastructureModule,
		UsersModule,
		ImagesModule,
		ListingsModule,
		RequestsModule,
		ConversationsModule,
		ExchangeModule,
		ReviewsModule,
		NotificationsModule,
		RealtimeEventsModule
	],
	providers: [{ provide: PasswordHasher, useClass: BcryptPasswordHasher }]
})
class SeedModule {}

type Counts = Record<'created' | 'existing', number>;
const counts = () => ({ created: 0, existing: 0 }) satisfies Counts;

const DAY_MS = 86_400_000;

function principal(user: UserRecord): Principal {
	return Object.freeze({
		id: user.id,
		role: user.role,
		displayName: user.displayName,
		isAdmin: user.role === 'ADMIN'
	});
}

class Seeder {
	private readonly logger = new Logger('Seed');
	private readonly people = new Map<DemoUser['key'], Principal>();
	private readonly listingIds = new Map<string, string>();
	private readonly requestIds = new Map<string, string>();
	readonly summary = {
		users: counts(),
		listings: counts(),
		images: counts(),
		requests: counts(),
		conversations: counts(),
		messages: counts()
	};

	/** Services not exported by their modules are taken from the context (CLI only). */
	private get<T>(type: abstract new (...args: never[]) => T): T {
		return this.app.get(type as never, { strict: false });
	}

	constructor(
		private readonly app: INestApplicationContext,
		private readonly password: string
	) {}

	async run(): Promise<void> {
		await this.users();
		await this.listings();
		await this.requests();
		await this.listingChats();
		await this.requestResponses();
	}

	private async users(): Promise<void> {
		const users = this.get(UsersService);
		const accounts = this.get(AccountsService);
		const hasher = this.get(PasswordHasher);
		for (const demo of DEMO_USERS) {
			let user = await users.findByEmail(demo.email);
			if (user) {
				if (
					user.displayName !== demo.displayName ||
					(!demo.admin && user.role !== 'STUDENT') ||
					!(await hasher.verify(this.password, user.passwordHash))
				) {
					throw new Error(`An existing account conflicts with ${demo.email}`);
				}
				this.summary.users.existing++;
			} else {
				user = await accounts.createPending({
					email: demo.email,
					displayName: demo.displayName,
					passwordHash: await hasher.hash(this.password)
				});
				if (!user) throw new Error(`Could not create ${demo.email}`);
				this.summary.users.created++;
			}
			user = await accounts.activate(user);
			if (demo.admin && user.role !== 'ADMIN') {
				const granted = await accounts.grantAdmin(demo.email);
				if (granted.outcome !== 'granted' && granted.outcome !== 'alreadyAdmin') {
					throw new Error(`Could not grant administrator access to ${demo.email}`);
				}
				user = granted.user;
			}
			this.people.set(demo.key, principal(user));
		}
	}

	private async listings(): Promise<void> {
		const listings = this.get(ListingsService);
		const images = this.get(ImagesService);
		for (const demo of DEMO_LISTINGS) {
			const me = this.person(demo.owner);
			const existing = (await listings.listByOwner(me.id)).find((l) => l.title === demo.title);
			if (existing) {
				this.listingIds.set(demo.key, existing.id);
				this.summary.listings.existing++;
				continue;
			}
			const photos = [];
			for (let i = 0; i < demo.photos; i++) {
				const buffer = await placeholderPng(demo.category, i + demo.key.length);
				const uploaded = await images.upload(me, {
					originalname: `${demo.key}-${i + 1}.png`,
					mimetype: 'image/png',
					size: buffer.length,
					buffer
				});
				photos.push({ id: uploaded.id, alt: '' });
				this.summary.images.created++;
			}
			const body = v.parse(ListingSchema, {
				title: demo.title,
				category: demo.category,
				description: demo.description,
				condition: demo.condition,
				exchangeType: demo.exchangeType,
				price: demo.price,
				images: photos
			});
			const listing = await listings.create(me, body);
			this.listingIds.set(demo.key, listing.id);
			this.summary.listings.created++;
		}
	}

	private async requests(): Promise<void> {
		const requests = this.get(RequestsService);
		for (const demo of DEMO_REQUESTS) {
			const me = this.person(demo.requester);
			const existing = (await requests.listByRequester(me.id)).find(
				(r) => r.description === demo.description
			);
			if (existing) {
				this.requestIds.set(demo.key, existing.id);
				this.summary.requests.existing++;
				continue;
			}
			const body = v.parse(RequestSchema, {
				title: demo.title,
				description: demo.description,
				category: demo.category,
				maxPrice: demo.maxPrice,
				desiredCondition: demo.desiredCondition,
				deadline:
					demo.deadlineInDays === null
						? null
						: serviceToday(new Date(Date.now() + demo.deadlineInDays * DAY_MS))
			});
			const request = await requests.create(me, body);
			this.requestIds.set(demo.key, request.id);
			this.summary.requests.created++;
		}
	}

	private async listingChats(): Promise<void> {
		const conversations = this.get(ConversationsService);
		const messages = this.get(MessageService);
		const query = this.get(ConversationQueryService);
		const listingOwners = new Map(DEMO_LISTINGS.map((l) => [l.key, l.owner]));
		for (const chat of DEMO_LISTING_CHATS) {
			const from = this.person(chat.from);
			const owner = this.person(listingOwners.get(chat.listing)!);
			const opened = await conversations.openListingConversation(
				from,
				this.listingId(chat.listing)
			);
			this.summary.conversations[opened.created ? 'created' : 'existing']++;
			const thread = await query.detail(opened.conversationId, from.id);
			for (const [index, text] of chat.messages.entries()) {
				const sender = index % 2 === 0 ? from : owner;
				const next = thread.messages[index];
				if (next) {
					if (next.senderId !== sender.id || next.body !== text) {
						throw new Error(
							`An existing conversation conflicts with the demo listing ${chat.listing}`
						);
					}
					this.summary.messages.existing++;
					continue;
				}
				await messages.send(sender, opened.conversationId, text);
				this.summary.messages.created++;
			}
		}
	}

	private async requestResponses(): Promise<void> {
		const conversations = this.get(ConversationsService);
		const query = this.get(ConversationQueryService);
		for (const response of DEMO_REQUEST_RESPONSES) {
			const from = this.person(response.from);
			const requestId = this.requestIds.get(response.request);
			if (!requestId) throw new Error(`Unknown demo request ${response.request}`);
			const existing = (await query.conversationsOfRequest(requestId)).find(
				(c) => c.counterpartId === from.id
			);
			if (existing) {
				this.summary.conversations.existing++;
				continue;
			}
			await conversations.respondToRequest(from, requestId, response.message);
			this.summary.conversations.created++;
			this.summary.messages.created++;
		}
	}

	private person(key: DemoUser['key']): Principal {
		const p = this.people.get(key);
		if (!p) throw new Error(`Unknown demo user ${key}`);
		return p;
	}

	private listingId(key: string): string {
		const id = this.listingIds.get(key);
		if (!id) throw new Error(`Unknown demo listing ${key}`);
		return id;
	}

	report(): void {
		for (const [name, c] of Object.entries(this.summary)) {
			this.logger.log(`${name}: ${c.created} created, ${c.existing} already present`);
		}
	}
}

async function main(): Promise<number> {
	if (process.argv.length !== 2 || process.env.DEMO_SEED !== 'true') {
		console.error('Set DEMO_SEED=true and DEMO_PASSWORD for an isolated evaluation database.');
		return 1;
	}
	const password = process.env.DEMO_PASSWORD;
	if (
		!password ||
		password.length < PASSWORD_MIN ||
		Buffer.byteLength(password) > PASSWORD_MAX_BYTES
	) {
		console.error(
			`DEMO_PASSWORD must be at least ${PASSWORD_MIN} characters and at most ${PASSWORD_MAX_BYTES} bytes.`
		);
		return 1;
	}
	if (loadConfig().email.sender !== 'log') {
		console.error('Demo seed requires the local email sender (EMAIL_SENDER=log).');
		return 1;
	}
	const app = await NestFactory.createApplicationContext(SeedModule, {
		logger: ['log', 'error', 'warn']
	});
	try {
		const seeder = new Seeder(app, password);
		if (!(await app.get(JobLock).runExclusive('demo-seed', 5 * 60_000, () => seeder.run()))) {
			console.error('Another process is seeding this database.');
			return 2;
		}
		seeder.report();
		console.log(`Demo accounts: ${DEMO_USERS.map((u) => u.email).join(', ')}.`);
		return 0;
	} finally {
		await app.close();
	}
}

main().then(
	(code) => process.exit(code),
	(error: unknown) => {
		console.error(error instanceof Error ? error.message : error);
		process.exit(1);
	}
);
