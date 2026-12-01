import type { ItemRequest, RequestSnippet, UserSummary } from '@karketplace/contracts';
import type { ItemRequestRecord } from './item-request.repository.js';
import { effectiveState } from './request.policy.js';

/** Contract view; `status`/`closeReason` are the effective ones (expired shows as CANCELED/EXPIRED). */
export function toItemRequestView(
	record: ItemRequestRecord,
	requester: UserSummary,
	now: Date
): ItemRequest {
	const state = effectiveState(record, now);
	return {
		id: record.id,
		requester,
		title: record.title,
		description: record.description,
		category: record.category,
		maxPrice: record.maxPrice,
		desiredCondition: record.desiredCondition,
		deadline: record.deadline,
		status: state.status,
		closeReason: state.closeReason,
		createdAt: record.createdAt.toISOString(),
		updatedAt: record.updatedAt.toISOString()
	};
}

export function toRequestSnippet(record: ItemRequestRecord, now: Date): RequestSnippet {
	return {
		id: record.id,
		title: record.title,
		description: record.description,
		status: effectiveState(record, now).status,
		requesterId: record.requesterId
	};
}
