/**
 * The users and auth services as the app wires them, with fakes for everything outside the
 * process: in-memory users and restrictions, an outbox instead of email, a fast stand-in for
 * bcrypt, the real Valkey adapters over `FakeValkey`, and (for `startAccounts`) a fake database
 * under `@Transactional()` that keeps the audit entries. `accountProviders` also serves HTTP test
 * apps (`startTestApp`), where only calls that never open a transaction may be made.
 */
import { randomUUID } from 'node:crypto';
import type { DynamicModule, INestApplicationContext, Provider, Type } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { ClsPluginTransactional } from '@nestjs-cls/transactional';
import { TransactionalAdapterPrisma } from '@nestjs-cls/transactional-adapter-prisma';
import { ClsModule } from 'nestjs-cls';
import { AuditLogService } from '../../../src/common/audit/audit-log.service.js';
import type { DomainEvent } from '../../../src/common/events/domain-events.js';
import { EventBus } from '../../../src/common/events/event-bus.js';
import { APP_CONFIG } from '../../../src/config/config.schema.js';
import {
	EmailSender,
	type EmailMessage
} from '../../../src/infrastructure/email/email-sender.port.js';
import {
	RateLimiter,
	RestrictionCache,
	TokenBlacklist,
	ValkeyRateLimiter,
	ValkeyRestrictionCache,
	ValkeyTokenBlacklist,
	ValkeyVerificationCodeStore,
	VerificationCodeStore
} from '../../../src/infrastructure/valkey/valkey-stores.js';
import { VALKEY } from '../../../src/infrastructure/valkey/valkey.providers.js';
import { AuthRateLimits } from '../../../src/modules/auth/auth-rate-limits.js';
import { PasswordHasher } from '../../../src/modules/auth/password-hasher.js';
import { PasswordResetService } from '../../../src/modules/auth/password-reset.service.js';
import { RegistrationService } from '../../../src/modules/auth/registration.service.js';
import { SessionCookie } from '../../../src/modules/auth/session-cookie.js';
import { JoseSessionTokens, SessionTokens } from '../../../src/modules/auth/session-token.js';
import { SessionService } from '../../../src/modules/auth/session.service.js';
import { VerificationCodes } from '../../../src/modules/auth/verification-codes.js';
import { AccountsService } from '../../../src/modules/users/accounts.service.js';
import { RestrictionPolicy } from '../../../src/modules/users/restriction-policy.service.js';
import {
	RestrictionRepository,
	type RestrictionRecord
} from '../../../src/modules/users/restriction.repository.js';
import {
	UserRepository,
	type NewPendingUser,
	type UserRecord
} from '../../../src/modules/users/user.repository.js';
import { UsersService } from '../../../src/modules/users/users.service.js';
import { FakeValkey } from './fake-valkey.js';
import { testConfig } from './http-app.js';

/** The `users` table. Each read and write hands out a fresh object, as a database would. */
export class MemoryUsers extends UserRepository {
	private readonly rows = new Map<string, UserRecord>();

	/** An account straight in the table: an ACTIVE, verified student unless `fields` say not. */
	add(fields: Partial<UserRecord> & { email: string }, password = 'password-1'): UserRecord {
		const now = new Date();
		const user: UserRecord = {
			id: randomUUID(),
			displayName: 'Test Student',
			passwordHash: PlainHasher.hashOf(password),
			role: 'STUDENT',
			status: 'ACTIVE',
			verifiedAt: now,
			tokenVersion: 1,
			createdAt: now,
			updatedAt: now,
			...fields
		};
		this.rows.set(user.id, user);
		return { ...user };
	}

	row(email: string): UserRecord | undefined {
		const user = [...this.rows.values()].find((u) => u.email === email);
		return user && { ...user };
	}

	count(): number {
		return this.rows.size;
	}

	async findById(id: string) {
		const user = this.rows.get(id);
		return user ? { ...user } : null;
	}

	async findByEmail(email: string) {
		return this.row(email) ?? null;
	}

	async findManyByIds(ids: readonly string[]) {
		return [...new Set(ids)].flatMap((id) => {
			const user = this.rows.get(id);
			return user ? [{ ...user }] : [];
		});
	}

	async createPending(input: NewPendingUser) {
		if (this.row(input.email)) {
			// What Prisma throws for the unique index on `email`.
			throw Object.assign(new Error('Unique constraint failed on the fields: (`email`)'), {
				code: 'P2002'
			});
		}
		return this.add({ ...input, status: 'PENDING', verifiedAt: null });
	}

	async activate(id: string, verifiedAt: Date) {
		return this.update(id, { status: 'ACTIVE', verifiedAt });
	}

	async replacePassword(id: string, passwordHash: string) {
		const tokenVersion = (this.rows.get(id)?.tokenVersion ?? 0) + 1;
		return this.update(id, { passwordHash, tokenVersion });
	}

	async setRole(id: string, role: UserRecord['role']) {
		return this.update(id, { role });
	}

	private update(id: string, changes: Partial<UserRecord>): UserRecord {
		const user = this.rows.get(id);
		if (!user) throw new Error('Record to update not found.');
		const updated = { ...user, ...changes, updatedAt: new Date() };
		this.rows.set(id, updated);
		return { ...updated };
	}
}

/** The `UserRestriction` table, written by tests (moderation is not part of these modules). */
export class MemoryRestrictions extends RestrictionRepository {
	readonly rows: RestrictionRecord[] = [];

	add(
		userId: string,
		fields: Partial<RestrictionRecord> & Pick<RestrictionRecord, 'scope'>
	): RestrictionRecord {
		const restriction: RestrictionRecord = {
			id: randomUUID(),
			userId,
			reason: 'Repeated spam listings',
			startsAt: new Date(Date.now() - 60_000),
			endsAt: null,
			createdById: randomUUID(),
			revokedAt: null,
			revokedById: null,
			reportId: null,
			createdAt: new Date(),
			...fields
		};
		this.rows.push(restriction);
		return restriction;
	}

	async findUnexpired(userId: string, now: Date) {
		return this.rows.filter(
			(r) => r.userId === userId && !r.revokedAt && (r.endsAt === null || r.endsAt > now)
		);
	}
}

/** Keeps every email instead of sending it. */
export class Outbox extends EmailSender {
	readonly sent: EmailMessage[] = [];

	async send(message: EmailMessage): Promise<void> {
		this.sent.push(message);
	}

	to(email: string): EmailMessage[] {
		return this.sent.filter((message) => message.to === email);
	}

	/** The 6-digit code of the latest email to `email`. */
	lastCode(email: string): string {
		const code = this.to(email)
			.at(-1)
			?.text.match(/\b(\d{6})\b/)?.[1];
		if (!code) throw new Error(`No code was sent to ${email}`);
		return code;
	}
}

/** bcrypt is slow on purpose; tests that are not about hashing use this stand-in. */
export class PlainHasher extends PasswordHasher {
	/** Comparisons made for an email without an account. */
	dummyChecks = 0;

	static hashOf(password: string): string {
		return `plain:${password}`;
	}

	async hash(password: string) {
		return PlainHasher.hashOf(password);
	}

	async verify(password: string, hash: string) {
		return hash === PlainHasher.hashOf(password);
	}

	async verifyDummy(): Promise<false> {
		this.dummyChecks += 1;
		return false;
	}
}

/** Stands in for `PrismaService` under `@Transactional()`; only the audit log uses it. */
export class FakeDatabase {
	readonly audit: Record<string, unknown>[] = [];
	readonly auditLog = {
		create: async ({ data }: { data: Record<string, unknown> }) => {
			this.audit.push(data);
			return data;
		},
		findFirst: async ({ where }: { where: Record<string, unknown> }) =>
			this.audit.find((entry) =>
				Object.entries(where).every(([field, value]) => entry[field] === value)
			) ?? null
	};

	async $transaction<T>(fn: (tx: unknown) => Promise<T>): Promise<T> {
		return fn(this);
	}
}

export interface AccountFakes {
	users: MemoryUsers;
	restrictions: MemoryRestrictions;
	outbox: Outbox;
	hasher: PlainHasher;
	valkey: FakeValkey;
}

export function accountFakes(): AccountFakes {
	return {
		users: new MemoryUsers(),
		restrictions: new MemoryRestrictions(),
		outbox: new Outbox(),
		hasher: new PlainHasher(),
		valkey: new FakeValkey()
	};
}

/** The services of the users and auth modules over `fakes` (no controllers, no guard). */
export function accountProviders(fakes: AccountFakes): Provider[] {
	return [
		{ provide: VALKEY, useValue: fakes.valkey.client },
		{ provide: VerificationCodeStore, useClass: ValkeyVerificationCodeStore },
		{ provide: TokenBlacklist, useClass: ValkeyTokenBlacklist },
		{ provide: RestrictionCache, useClass: ValkeyRestrictionCache },
		{ provide: RateLimiter, useClass: ValkeyRateLimiter },
		{ provide: EmailSender, useValue: fakes.outbox },
		{ provide: UserRepository, useValue: fakes.users },
		{ provide: RestrictionRepository, useValue: fakes.restrictions },
		{ provide: PasswordHasher, useValue: fakes.hasher },
		{ provide: SessionTokens, useClass: JoseSessionTokens },
		UsersService,
		AccountsService,
		RestrictionPolicy,
		SessionService,
		RegistrationService,
		PasswordResetService,
		SessionCookie,
		AuthRateLimits,
		VerificationCodes
	];
}

export interface Accounts extends AccountFakes {
	database: FakeDatabase;
	/** Every domain event delivered, in order. */
	events: DomainEvent[];
	get<T>(token: Type<T> | (abstract new (...args: never[]) => T)): T;
	close(): Promise<void>;
}

/** A Nest application context with the account services, the event bus and the audit log. */
export async function startAccounts(env: Record<string, string> = {}): Promise<Accounts> {
	const fakes = accountFakes();
	const database = new FakeDatabase();
	const databaseModule: DynamicModule = {
		module: class FakeDatabaseModule {},
		providers: [{ provide: FakeDatabase, useValue: database }],
		exports: [FakeDatabase]
	};
	const root: DynamicModule = {
		module: class AccountsTestModule {},
		imports: [
			ClsModule.forRoot({
				global: true,
				plugins: [
					new ClsPluginTransactional({
						imports: [databaseModule],
						adapter: new TransactionalAdapterPrisma({ prismaInjectionToken: FakeDatabase })
					})
				]
			})
		],
		providers: [
			{ provide: APP_CONFIG, useValue: testConfig(env) },
			EventBus,
			AuditLogService,
			...accountProviders(fakes)
		]
	};
	const app: INestApplicationContext = await NestFactory.createApplicationContext(root, {
		logger: false
	});
	const events: DomainEvent[] = [];
	app.get(EventBus).subscribeAll((event) => {
		events.push(event);
	});
	return {
		...fakes,
		database,
		events,
		get: (token) => app.get(token as Type),
		close: () => app.close()
	};
}
