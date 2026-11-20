import {
	CATEGORIES,
	CONDITIONS,
	CURSOR_MAX,
	MAX_PRICE_KRW,
	REQUEST_DESCRIPTION_MAX,
	REQUEST_SORTS,
	REQUEST_TITLE_MAX,
	SEARCH_QUERY_MAX,
	serviceToday,
	type CurrentUser,
	type ItemRequest,
	type RequestInput,
	type RequestSearch,
	type Result
} from '@karketplace/contracts';
import { searchOption } from './search-params.ts';

export function parseRequestSearch(params: Pick<URLSearchParams, 'get'>): RequestSearch {
	const cursor = params.get('cursor');
	const sort = searchOption(REQUEST_SORTS, params.get('sort'));
	return {
		q: params.get('q')?.trim().slice(0, SEARCH_QUERY_MAX) || undefined,
		category: searchOption(CATEGORIES, params.get('category')),
		desiredCondition: searchOption(CONDITIONS, params.get('desiredCondition')),
		sort: sort === 'newest' ? undefined : sort,
		cursor: cursor && cursor.length <= CURSOR_MAX ? cursor : undefined
	};
}

export function requestRestriction(
	user: CurrentUser | undefined,
	scope: 'POST_CONTENT' | 'COMMUNICATE'
) {
	return user?.restrictions.find(
		(restriction) => restriction.scope === scope || restriction.scope === 'ALL'
	);
}

export function requestTitle(item: Pick<ItemRequest, 'title'>) {
	return item.title || 'Item request';
}

export function readRequestFields(form: FormData): Result<RequestInput> {
	const value = (name: string) => {
		const field = form.get(name);
		return typeof field === 'string' ? field.trim() : '';
	};
	const title = value('title') || null;
	const description = value('description');
	const category = searchOption(CATEGORIES, value('category')) ?? null;
	const budget = value('maxPrice');
	const maxPrice = budget ? Number(budget) : null;
	const desiredCondition = searchOption(CONDITIONS, value('desiredCondition')) ?? null;
	const deadline = value('deadline') || null;
	const fieldErrors: Record<string, string> = {};

	if (!description) fieldErrors.description = 'Describe what you are looking for.';
	else if (description.length > REQUEST_DESCRIPTION_MAX)
		fieldErrors.description =
			'Keep the description under ' + REQUEST_DESCRIPTION_MAX + ' characters.';
	if (title && title.length > REQUEST_TITLE_MAX)
		fieldErrors.title = 'Keep the title under ' + REQUEST_TITLE_MAX + ' characters.';
	if (maxPrice !== null && (!/^\d+$/.test(budget) || maxPrice > MAX_PRICE_KRW))
		fieldErrors.maxPrice =
			'Enter a whole-won budget from ₩0 to ₩' + MAX_PRICE_KRW.toLocaleString('en-KR') + '.';
	if (deadline) {
		const utcDay = new Date(deadline + 'T00:00:00Z');
		if (
			!/^\d{4}-\d{2}-\d{2}$/.test(deadline) ||
			Number.isNaN(utcDay.getTime()) ||
			utcDay.toISOString().slice(0, 10) !== deadline
		)
			fieldErrors.deadline = 'Choose a valid date.';
		else if (deadline < serviceToday())
			fieldErrors.deadline = 'Choose today or a future date in Korea time.';
	}
	if (Object.keys(fieldErrors).length) {
		return {
			ok: false,
			error: { code: 'VALIDATION', message: 'Check the highlighted fields.', fieldErrors }
		};
	}
	return { ok: true, data: { title, description, category, maxPrice, desiredCondition, deadline } };
}
