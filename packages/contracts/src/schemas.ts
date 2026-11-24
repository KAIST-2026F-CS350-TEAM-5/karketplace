/**
 * Valibot schemas for request bodies and query strings.
 *
 * - Field names are the input field names the forms use, so `toFieldErrors` produces keys they
 *   already read (`errors.title`, `errors.price`, ...).
 * - Messages are user-facing.
 * - `v.object` drops unknown keys, so a client may send an input object as it is.
 * - Each schema's output is what the API handler receives (trimmed strings, `''` turned into
 *   `null` for optional text, numbers parsed from query strings, defaults applied).
 * - Rules that need the database or the acting user (ownership, state, restrictions, image
 *   ownership) are not here; they are listed beside each route in `routes.ts`.
 */
import * as v from 'valibot';
import {
	REPORT_REASONS,
	REPORT_STATUSES,
	REPORT_TARGET_TYPES,
	RESTRICTION_SCOPES
} from './domain.ts';
import {
	CURSOR_MAX,
	MODERATION_NOTE_MAX,
	PAGE_LIMIT_DEFAULT,
	PAGE_LIMIT_MAX,
	PROPOSAL_LOCATION_MAX,
	PROPOSAL_NOTE_MAX,
	REPORT_DETAILS_MAX,
	RESTRICTION_DURATION_MAX_DAYS,
	RESTRICTION_REASON_MAX,
	REVIEW_COMMENT_MAX,
	REVIEW_RATING_MAX,
	REVIEW_RATING_MIN
} from './limits.ts';

/* ------------------------------------------------------------------ building blocks */

/** An integer from a query string (`"20"`) or a JSON number. */
const queryInt = (min: number, max: number, message: string) =>
	v.pipe(
		v.union(
			[
				v.number(message),
				v.pipe(v.string(message), v.trim(), v.regex(/^\d+$/, message), v.transform(Number))
			],
			message
		),
		v.integer(message),
		v.minValue(min, message),
		v.maxValue(max, message)
	);

/* ------------------------------------------------------------------ paging and queries */

/** `limit` (default 20, max 100) and `cursor`, shared by every list route. */
export const PageQuerySchema = v.object({
	limit: v.optional(
		queryInt(1, PAGE_LIMIT_MAX, `Use a page size from 1 to ${PAGE_LIMIT_MAX}.`),
		PAGE_LIMIT_DEFAULT
	),
	cursor: v.optional(
		v.pipe(
			v.string('This page link is not valid.'),
			v.nonEmpty('This page link is not valid.'),
			v.maxLength(CURSOR_MAX, 'This page link is not valid.')
		)
	)
});

export const ReportListQuerySchema = v.object({
	...PageQuerySchema.entries,
	status: v.optional(v.picklist(REPORT_STATUSES, 'Choose a report status.'))
});

/* ------------------------------------------------------------------ issues to fieldErrors */

/** The parts of a Valibot issue or a Standard Schema issue that `toFieldErrors` reads. */
export interface IssueLike {
	readonly message: string;
	readonly path?: ReadonlyArray<unknown> | undefined;
}

function topLevelKey(issue: IssueLike): string | null {
	const first = issue.path?.[0];
	if (first === undefined || first === null) return null;
	const key = typeof first === 'object' && 'key' in first ? (first as { key: unknown }).key : first;
	return typeof key === 'string' ? key : typeof key === 'number' ? String(key) : null;
}

/**
 * First message per top-level input field. A nested issue (`images[2].id`) is reported under its
 * top-level field (`images`). `aliases` renames keys for forms that use another name.
 */
export function toFieldErrors(
	issues: readonly IssueLike[],
	aliases: Readonly<Record<string, string>> = {}
): Record<string, string> {
	const fieldErrors: Record<string, string> = {};
	for (const issue of issues) {
		const key = topLevelKey(issue);
		if (key === null) continue;
		const name = aliases[key] ?? key;
		fieldErrors[name] ??= issue.message;
	}
	return fieldErrors;
}

/* ------------------------------------------------------------------ inferred wire types */

export type PageQuery = v.InferOutput<typeof PageQuerySchema>;

const optionalText = (max: number, message: string) =>
	v.nullish(
		v.pipe(
			v.string(),
			v.trim(),
			v.maxLength(max, message),
			v.transform((value) => value || null)
		),
		null
	);

/** A meeting proposal. The API checks the date against its own clock on submission. */
export const ProposalSchema = v.object({
	scheduledAt: v.pipe(
		v.string('Choose a date and time.'),
		v.trim(),
		v.isoTimestamp('Choose a date and time.'),
		v.check((value) => Date.parse(value) > Date.now(), 'Choose a time in the future.'),
		v.transform((value) => new Date(value).toISOString())
	),
	location: v.pipe(
		v.string('Add a meeting place.'),
		v.trim(),
		v.nonEmpty('Add a meeting place.'),
		v.maxLength(PROPOSAL_LOCATION_MAX, 'The meeting place is too long.')
	),
	note: optionalText(PROPOSAL_NOTE_MAX, 'The note is too long.')
});

const CHOOSE_RATING = 'Choose a rating from 1 to 5 stars.';

export const ReviewSchema = v.object({
	rating: v.pipe(
		v.number(CHOOSE_RATING),
		v.integer(CHOOSE_RATING),
		v.minValue(REVIEW_RATING_MIN, CHOOSE_RATING),
		v.maxValue(REVIEW_RATING_MAX, CHOOSE_RATING)
	),
	comment: optionalText(REVIEW_COMMENT_MAX, 'The comment is too long.')
});

const requiredText = (max: number, required: string, tooLong: string) =>
	v.pipe(v.string(required), v.trim(), v.nonEmpty(required), v.maxLength(max, tooLong));

export const ReportSchema = v.pipe(
	v.object({
		targetType: v.picklist(REPORT_TARGET_TYPES, 'Choose what to report.'),
		targetId: v.pipe(v.string(), v.nonEmpty('Choose what to report.')),
		reason: v.picklist(REPORT_REASONS, 'Choose a reason.'),
		details: optionalText(REPORT_DETAILS_MAX, 'The details are too long.')
	}),
	v.forward(
		v.partialCheck(
			[['reason'], ['details']],
			(input) => input.reason !== 'OTHER' || input.details !== null,
			'Tell us briefly what is wrong.'
		),
		['details']
	)
);

export const RemoveContentSchema = v.object({
	note: requiredText(MODERATION_NOTE_MAX, 'Add a note.', 'The note is too long.')
});

export const ResolveReportSchema = v.object({
	note: requiredText(MODERATION_NOTE_MAX, 'Add a resolution note.', 'The note is too long.')
});

export const LiftRestrictionSchema = v.object({
	note: v.optional(
		v.pipe(v.string(), v.trim(), v.maxLength(MODERATION_NOTE_MAX, 'The note is too long.')),
		''
	)
});

const durationMessage = 'Choose a duration.';
export const RestrictionSchema = v.object({
	userId: v.pipe(v.string(), v.nonEmpty('Choose the account to restrict.')),
	scope: v.picklist(RESTRICTION_SCOPES, 'Choose what to restrict.'),
	durationDays: v.nullish(
		v.pipe(
			v.number(durationMessage),
			v.integer(durationMessage),
			v.minValue(1, durationMessage),
			v.maxValue(RESTRICTION_DURATION_MAX_DAYS, durationMessage)
		),
		null
	),
	reason: requiredText(
		RESTRICTION_REASON_MAX,
		'Give the reason the student will see.',
		'The reason is too long.'
	)
});
