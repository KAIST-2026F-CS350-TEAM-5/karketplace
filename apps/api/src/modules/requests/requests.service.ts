/**
 * Use cases behind `RequestsController`: the board, reading one request, posting, and the
 * requester's edits and status changes (made by `RequestStateService`).
 */
import { Injectable } from '@nestjs/common';
import {
	serviceToday,
	type ItemRequest,
	type RequestBody,
	type RequestListQuery,
	type RequestSnippet
} from '@karketplace/contracts';
import type { Principal } from '../../common/auth/auth.decorators.js';
import { notFound } from '../../common/errors/app-error.js';
import { EventBus } from '../../common/events/event-bus.js';
import type { Page } from '../../common/persistence/pagination.js';
import { Transactional } from '../../common/persistence/transactional.js';
import { RestrictionPolicy } from '../users/restriction-policy.service.js';
import { UsersService } from '../users/users.service.js';
import {
	ItemRequestRepository,
	type ItemRequestContent,
	type ItemRequestRecord
} from './item-request.repository.js';
import { RequestStateService } from './request-state.service.js';
import { isVisibleTo, REQUEST_MESSAGES } from './request.policy.js';
import { toItemRequestView, toRequestSnippet } from './requests.views.js';

/** The validated body as stored content (the schema already turned blanks into `null`). */
function contentOf(body: RequestBody): ItemRequestContent {
	return {
		title: body.title,
		description: body.description,
		category: body.category,
		maxPrice: body.maxPrice,
		desiredCondition: body.desiredCondition,
		deadline: body.deadline
	};
}

@Injectable()
export class RequestsService {
	constructor(
		private readonly requests: ItemRequestRepository,
		private readonly state: RequestStateService,
		private readonly users: UsersService,
		private readonly restrictions: RestrictionPolicy,
		private readonly events: EventBus
	) {}

	/**
	 * `listRequests`: ACTIVE and not past the deadline, filtered and sorted by the query. The query
	 * and the views judge the deadlines at the same moment, so a page never shows a request it
	 * selected as active as expired.
	 */
	async list(query: RequestListQuery): Promise<Page<ItemRequest>> {
		const now = new Date();
		const page = await this.requests.listActive({ ...query, today: serviceToday(now) });
		return { items: await this.toViews(page.items, now), nextCursor: page.nextCursor };
	}

	/** `getRequest`: any status, except that a REMOVED one is hidden from other students. */
	async get(me: Principal, id: string): Promise<ItemRequest> {
		const request = await this.requests.findById(id);
		if (!request) throw notFound(REQUEST_MESSAGES.notFound);
		if (!isVisibleTo(request, me)) throw notFound(REQUEST_MESSAGES.removed);
		return this.toView(request);
	}

	/** Internal record for notification text and report target checks. */
	findById(id: string): Promise<ItemRequestRecord | null> {
		return this.requests.findById(id);
	}

	/** Internal records for the administrator's report previews. */
	findManyByIds(ids: readonly string[]): Promise<ItemRequestRecord[]> {
		return this.requests.findManyByIds(ids);
	}

	/** Internal subject summaries as of the same instant for the whole conversation page. */
	async snippets(ids: readonly string[]): Promise<Map<string, RequestSnippet>> {
		const records = await this.requests.findManyByIds(ids);
		const now = new Date();
		return new Map(records.map((record) => [record.id, toRequestSnippet(record, now)]));
	}

	async listByRequester(requesterId: string): Promise<ItemRequest[]> {
		return this.toViews(await this.requests.findByRequester(requesterId), new Date());
	}

	/** `createRequest`: guard POST_CONTENT, then an ACTIVE request. */
	@Transactional()
	async create(me: Principal, body: RequestBody): Promise<ItemRequest> {
		await this.restrictions.assertAllowed(me.id, 'POST_CONTENT');
		const request = await this.requests.create({ requesterId: me.id, ...contentOf(body) });
		await this.events.publish('request.changed', {
			requestId: request.id,
			requesterId: me.id
		});
		return this.toView(request);
	}

	async update(me: Principal, id: string, body: RequestBody): Promise<ItemRequest> {
		return this.toView(await this.state.edit(id, me, contentOf(body)));
	}

	async fulfill(me: Principal, id: string): Promise<ItemRequest> {
		return this.toView(await this.state.fulfill(id, me));
	}

	async cancel(me: Principal, id: string): Promise<ItemRequest> {
		return this.toView(await this.state.cancel(id, me));
	}

	async remove(me: Principal, id: string): Promise<ItemRequest> {
		return this.toView(await this.state.removeByOwner(id, me));
	}

	/** Views with the requesters' summaries (one query), in the input order, as of `now`. */
	private async toViews(records: readonly ItemRequestRecord[], now: Date): Promise<ItemRequest[]> {
		if (records.length === 0) return [];
		const requesters = await this.users.summaries(records.map((r) => r.requesterId));
		return records.map((r) =>
			toItemRequestView(
				r,
				requesters.get(r.requesterId) ?? { id: r.requesterId, displayName: 'Unknown student' },
				now
			)
		);
	}

	private async toView(record: ItemRequestRecord): Promise<ItemRequest> {
		const [view] = await this.toViews([record], new Date());
		return view!;
	}
}
