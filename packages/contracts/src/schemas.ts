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
import { isEvaluationEmail } from './auth.ts';
import {
	CATEGORIES,
	CONDITIONS,
	EXCHANGE_TYPES,
	LISTING_SORTS,
	REPORT_REASONS,
	REPORT_STATUSES,
	REPORT_TARGET_TYPES,
	REQUEST_SORTS,
	RESTRICTION_SCOPES
} from './domain.ts';
import {
	CURSOR_MAX,
	EMAIL_MAX,
	IMAGE_ALT_MAX,
	KAIST_EMAIL_PATTERN,
	LISTING_DESCRIPTION_MAX,
	LISTING_TITLE_MAX,
	MAX_LISTING_IMAGES,
	MAX_PRICE_KRW,
	MESSAGE_MAX,
	MIN_LISTING_IMAGES,
	MODERATION_NOTE_MAX,
	NAME_MAX,
	NAME_MIN,
	PAGE_LIMIT_DEFAULT,
	PAGE_LIMIT_MAX,
	PASSWORD_MAX_BYTES,
	PASSWORD_MIN,
	PROPOSAL_LOCATION_MAX,
	PROPOSAL_NOTE_MAX,
	REPORT_DETAILS_MAX,
	REQUEST_DESCRIPTION_MAX,
	REQUEST_TITLE_MAX,
	RESTRICTION_DURATION_MAX_DAYS,
	RESTRICTION_REASON_MAX,
	REVIEW_COMMENT_MAX,
	REVIEW_RATING_MAX,
	REVIEW_RATING_MIN,
	SEARCH_QUERY_MAX,
	VERIFICATION_CODE_PATTERN
} from './limits.ts';
import { isCalendarDate, serviceToday } from './time.ts';

/* ------------------------------------------------------------------ building blocks */

/**
 * `v.object` for a form body: a required field that is missing answers with the message the field
 * gives a missing value ("Enter your email."), not Valibot's generic `Invalid key: Expected
 * "email" but received undefined`. Other object issues keep Valibot's message.
 */
function form<const TEntries extends v.ObjectEntries>(entries: TEntries) {
	return v.object(entries, (issue) => {
		const key = issue.path?.[0]?.key;
		const field = typeof key === 'string' && Object.hasOwn(entries, key) ? entries[key] : undefined;
		return (field && v.safeParse(field, undefined).issues?.[0]?.message) || issue.message;
	});
}

const NOT_KAIST = 'Use your KAIST email address ending in kaist.ac.kr.';
const INCORRECT_CREDENTIALS = 'Email or password is incorrect.';

/** Text PostgreSQL can store and compare. PostgreSQL refuses U+0000 (NUL) in text values. */
const storable = (message: string) =>
	v.check((value: string) => !value.includes('\u0000'), message);

/** An email as typed: present, trimmed and lower-cased. */
const email = v.pipe(
	v.string('Enter your email.'),
	v.trim(),
	v.toLowerCase(),
	v.nonEmpty('Enter your email.'),
	storable('Remove unsupported characters from the email address.')
);

const kaistEmail = v.pipe(
	email,
	v.maxLength(EMAIL_MAX, NOT_KAIST),
	v.regex(KAIST_EMAIL_PATTERN, NOT_KAIST)
);

/** A new password. Not trimmed: spaces are part of a password. */
const newPassword = v.pipe(
	v.string(`Use at least ${PASSWORD_MIN} characters.`),
	v.minLength(PASSWORD_MIN, `Use at least ${PASSWORD_MIN} characters.`),
	v.maxBytes(PASSWORD_MAX_BYTES, `Use a shorter password (at most ${PASSWORD_MAX_BYTES} bytes).`)
);

/** A 6-digit verification or reset code. */
const code = (message: string) =>
	v.pipe(v.string(message), v.trim(), v.regex(VERIFICATION_CODE_PATTERN, message));

/** Opaque id in a body. Path ids are strings in the URL; the API answers NOT_FOUND for bad ones. */
const ID_MAX = 100;
const id = (message: string) =>
	v.pipe(v.string(message), v.trim(), v.nonEmpty(message), v.maxLength(ID_MAX, message));

/** Required text: trimmed, not empty, at most `max` characters. */
const requiredText = (max: number, required: string, tooLong: string) =>
	v.pipe(v.string(required), v.trim(), v.nonEmpty(required), v.maxLength(max, tooLong));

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

/** A search keyword: trimmed; blank means no keyword. */
const optionalQueryText = v.optional(
	v.pipe(
		v.string('Enter search words.'),
		v.trim(),
		v.maxLength(SEARCH_QUERY_MAX, `Keep the search under ${SEARCH_QUERY_MAX} characters.`),
		storable('The search words contain a character that cannot be searched.'),
		v.transform((value) => (value === '' ? undefined : value))
	)
);

const SEARCH_PRICE = 'Enter a price in won (whole number).';

/** `GET /listings` (searchListings): the fields of `ListingSearch` plus a page size. */
export const ListingSearchQuerySchema = v.object({
	...PageQuerySchema.entries,
	q: optionalQueryText,
	category: v.optional(v.picklist(CATEGORIES, 'Choose a valid category.')),
	condition: v.optional(v.picklist(CONDITIONS, 'Choose a valid condition.')),
	exchangeType: v.optional(v.picklist(EXCHANGE_TYPES, 'Choose Sale or Giveaway.')),
	minPrice: v.optional(queryInt(0, MAX_PRICE_KRW, SEARCH_PRICE)),
	maxPrice: v.optional(queryInt(0, MAX_PRICE_KRW, SEARCH_PRICE)),
	sort: v.optional(v.picklist(LISTING_SORTS, 'Choose a valid sort order.'), 'newest')
});

/** `GET /requests` (listRequests): the fields of `RequestSearch` plus a page size. */
export const RequestListQuerySchema = v.object({
	...PageQuerySchema.entries,
	q: optionalQueryText,
	category: v.optional(v.picklist(CATEGORIES, 'Choose a valid category.')),
	desiredCondition: v.optional(v.picklist(CONDITIONS, 'Choose a valid condition.')),
	sort: v.optional(v.picklist(REQUEST_SORTS, 'Choose a valid sort order.'), 'newest')
});

export const ReportListQuerySchema = v.object({
	...PageQuerySchema.entries,
	status: v.optional(v.picklist(REPORT_STATUSES, 'Choose a report status.'))
});

export type ReportListQuery = v.InferOutput<typeof ReportListQuerySchema>;

export const NotificationPreferencesSchema = v.object({
	webPush: v.boolean('Choose whether to enable Web Push.')
});

/* ------------------------------------------------------------------ authentication */

const accountName = v.pipe(
	v.string(`Enter your name (at least ${NAME_MIN} characters).`),
	v.trim(),
	v.minLength(NAME_MIN, `Enter your name (at least ${NAME_MIN} characters).`),
	v.maxLength(NAME_MAX, `Keep your name under ${NAME_MAX} characters.`),
	storable('Remove unsupported characters from your name.')
);

export const RegisterSchema = form({
	name: accountName,
	email: kaistEmail,
	password: newPassword
});

export const EvaluationRegisterSchema = form({
	name: accountName,
	password: newPassword
});

export const VerifyEmailSchema = form({
	email: v.pipe(
		email,
		v.maxLength(EMAIL_MAX, NOT_KAIST),
		v.check((value) => KAIST_EMAIL_PATTERN.test(value) || isEvaluationEmail(value), NOT_KAIST)
	),
	code: code('The code has 6 digits.')
});

/** `resendVerification` and `requestPasswordReset`. */
export const EmailSchema = form({ email: kaistEmail });

/** Any address and any stored password: a wrong one is INVALID_CREDENTIALS, not VALIDATION. */
export const LoginSchema = form({
	email: v.pipe(email, v.maxLength(EMAIL_MAX, INCORRECT_CREDENTIALS)),
	password: v.pipe(
		v.string('Enter your password.'),
		v.nonEmpty('Enter your password.'),
		// bcrypt cannot have stored a longer one; reject before hashing.
		v.maxBytes(PASSWORD_MAX_BYTES, INCORRECT_CREDENTIALS)
	)
});

export const ResetPasswordSchema = form({
	email: kaistEmail,
	code: code('Enter the 6-digit code.'),
	password: newPassword
});

/* ------------------------------------------------------------------ listings */

const UNSAVABLE = 'This text contains a character that cannot be saved.';

const ListingImageRefSchema = form({
	id: id('One or more photos have not finished uploading.'),
	alt: v.optional(
		v.pipe(
			v.string('Describe the photo in words.'),
			v.trim(),
			v.maxLength(IMAGE_ALT_MAX, `Keep photo descriptions under ${IMAGE_ALT_MAX} characters.`),
			storable(UNSAVABLE)
		),
		''
	)
});

const PRICE_MESSAGE = 'Enter a price in won (whole number above 0).';

/**
 * `createListing` and `updateListing` body (`ListingInput`). Price is required for SALE and forced
 * to `null` for GIVEAWAY. Images: 1 to 7, in display order, no id twice.
 */
export const ListingSchema = v.pipe(
	form({
		title: v.pipe(
			requiredText(
				LISTING_TITLE_MAX,
				'Add a title.',
				`Keep the title under ${LISTING_TITLE_MAX} characters.`
			),
			storable(UNSAVABLE)
		),
		category: v.picklist(CATEGORIES, 'Choose a category.'),
		description: v.pipe(
			requiredText(
				LISTING_DESCRIPTION_MAX,
				'Describe the item.',
				`Keep the description under ${LISTING_DESCRIPTION_MAX} characters.`
			),
			storable(UNSAVABLE)
		),
		condition: v.picklist(CONDITIONS, 'Choose a condition.'),
		exchangeType: v.picklist(EXCHANGE_TYPES, 'Choose Sale or Giveaway.'),
		price: v.nullish(v.number(PRICE_MESSAGE), null),
		images: v.pipe(
			v.array(ListingImageRefSchema, 'Add at least one photo.'),
			v.minLength(MIN_LISTING_IMAGES, 'Add at least one photo.'),
			v.maxLength(MAX_LISTING_IMAGES, `Use at most ${MAX_LISTING_IMAGES} photos.`),
			// Ids are UUIDs, the same in either letter case.
			v.check(
				(images) => new Set(images.map((image) => image.id.toLowerCase())).size === images.length,
				'Each photo can be used only once.'
			)
		)
	}),
	v.forward(
		v.partialCheck(
			[['exchangeType'], ['price']],
			(input) =>
				input.exchangeType !== 'SALE' ||
				(input.price !== null && Number.isInteger(input.price) && input.price > 0),
			PRICE_MESSAGE
		),
		['price']
	),
	v.forward(
		v.partialCheck(
			[['exchangeType'], ['price']],
			(input) =>
				input.exchangeType !== 'SALE' || input.price === null || input.price <= MAX_PRICE_KRW,
			'That price is too high.'
		),
		['price']
	),
	v.transform((input) => ({
		...input,
		price: input.exchangeType === 'SALE' ? input.price : null
	}))
);

/* ------------------------------------------------------------------ item requests */

const BUDGET_MESSAGE = `Enter a whole-won budget from ₩0 to ₩${MAX_PRICE_KRW.toLocaleString('en-KR')}.`;
const INVALID_DATE = 'Choose a valid date.';

/** `createRequest` and `updateRequest` body (`RequestInput`). Only the description is required. */
export const RequestSchema = form({
	/** Optional: missing, `null` or blank is no title. */
	title: v.nullish(
		v.pipe(
			v.string('Enter the title as text.'),
			v.trim(),
			v.maxLength(REQUEST_TITLE_MAX, `Keep the title under ${REQUEST_TITLE_MAX} characters.`),
			storable(UNSAVABLE),
			v.transform((value) => value || null)
		),
		null
	),
	description: v.pipe(
		requiredText(
			REQUEST_DESCRIPTION_MAX,
			'Describe what you are looking for.',
			`Keep the description under ${REQUEST_DESCRIPTION_MAX} characters.`
		),
		storable(UNSAVABLE)
	),
	category: v.nullish(v.picklist(CATEGORIES, 'Choose a valid category.'), null),
	maxPrice: v.nullish(
		v.pipe(
			v.number(BUDGET_MESSAGE),
			v.integer(BUDGET_MESSAGE),
			v.minValue(0, BUDGET_MESSAGE),
			v.maxValue(MAX_PRICE_KRW, BUDGET_MESSAGE)
		),
		null
	),
	desiredCondition: v.nullish(v.picklist(CONDITIONS, 'Choose a valid condition.'), null),
	/** A calendar date in Korea, today or later by the server's clock when the request arrives. */
	deadline: v.nullish(
		v.pipe(
			v.string(INVALID_DATE),
			v.isoDate(INVALID_DATE),
			// `v.isoDate` alone lets `2026-02-31` through.
			v.check(isCalendarDate, INVALID_DATE),
			v.check((date) => date >= serviceToday(), 'Choose today or a future date in Korea time.')
		),
		null
	)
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
export type ListingSearchQuery = v.InferOutput<typeof ListingSearchQuerySchema>;
export type RequestListQuery = v.InferOutput<typeof RequestListQuerySchema>;
export type RegisterBody = v.InferOutput<typeof RegisterSchema>;
export type EvaluationRegisterBody = v.InferOutput<typeof EvaluationRegisterSchema>;
export type VerifyEmailBody = v.InferOutput<typeof VerifyEmailSchema>;
export type EmailBody = v.InferOutput<typeof EmailSchema>;
export type LoginBody = v.InferOutput<typeof LoginSchema>;
export type ResetPasswordBody = v.InferOutput<typeof ResetPasswordSchema>;
export type ListingBody = v.InferOutput<typeof ListingSchema>;
export type RequestBody = v.InferOutput<typeof RequestSchema>;

export const RequestResponseSchema = form({
	message: v.pipe(
		requiredText(MESSAGE_MAX, 'Write a message.', 'Message is too long.'),
		storable('Remove unsupported characters from the message.')
	)
});

export const OpenListingConversationSchema = form({ listingId: id('Choose a listing.') });

export const SendMessageSchema = form({
	clientMessageId: v.optional(v.pipe(v.string(), v.uuid('Use a valid message identifier.'))),
	body: v.pipe(
		requiredText(
			MESSAGE_MAX,
			'Write a message first.',
			'Keep messages under ' + MESSAGE_MAX + ' characters.'
		),
		storable('Remove unsupported characters from the message.')
	)
});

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
		v.maxLength(PROPOSAL_LOCATION_MAX, 'The meeting place is too long.'),
		storable('Remove unsupported characters from the meeting place.')
	),
	note: v.pipe(
		optionalText(PROPOSAL_NOTE_MAX, 'The note is too long.'),
		v.check(
			(value) => value === null || !value.includes('\u0000'),
			'Remove unsupported characters from the note.'
		)
	)
});

export type ProposalBody = v.InferOutput<typeof ProposalSchema>;

const CHOOSE_RATING = 'Choose a rating from 1 to 5 stars.';

export const ReviewSchema = v.object({
	rating: v.pipe(
		v.number(CHOOSE_RATING),
		v.integer(CHOOSE_RATING),
		v.minValue(REVIEW_RATING_MIN, CHOOSE_RATING),
		v.maxValue(REVIEW_RATING_MAX, CHOOSE_RATING)
	),
	comment: v.pipe(
		optionalText(REVIEW_COMMENT_MAX, 'The comment is too long.'),
		v.check(
			(value) => value === null || !value.includes('\u0000'),
			'Remove unsupported characters from the comment.'
		)
	)
});

export type ReviewBody = v.InferOutput<typeof ReviewSchema>;

export const ReportSchema = v.pipe(
	v.object({
		targetType: v.picklist(REPORT_TARGET_TYPES, 'Choose what to report.'),
		targetId: v.pipe(v.string(), v.nonEmpty('Choose what to report.')),
		reason: v.picklist(REPORT_REASONS, 'Choose a reason.'),
		details: v.pipe(
			optionalText(REPORT_DETAILS_MAX, 'The details are too long.'),
			v.check((value) => value === null || !value.includes('\u0000'), UNSAVABLE)
		)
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

export type ReportBody = v.InferOutput<typeof ReportSchema>;

export const RemoveContentSchema = v.object({
	note: v.pipe(
		requiredText(MODERATION_NOTE_MAX, 'Add a note.', 'The note is too long.'),
		storable(UNSAVABLE)
	)
});

export const ResolveReportSchema = v.object({
	note: v.pipe(
		requiredText(MODERATION_NOTE_MAX, 'Add a resolution note.', 'The note is too long.'),
		storable(UNSAVABLE)
	)
});

export const LiftRestrictionSchema = v.object({
	note: v.optional(
		v.pipe(
			v.string(),
			v.trim(),
			v.maxLength(MODERATION_NOTE_MAX, 'The note is too long.'),
			storable(UNSAVABLE)
		),
		''
	)
});

export type LiftRestrictionBody = v.InferOutput<typeof LiftRestrictionSchema>;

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
	reason: v.pipe(
		requiredText(
			RESTRICTION_REASON_MAX,
			'Give the reason the student will see.',
			'The reason is too long.'
		),
		storable(UNSAVABLE)
	)
});

export type RestrictionBody = v.InferOutput<typeof RestrictionSchema>;
