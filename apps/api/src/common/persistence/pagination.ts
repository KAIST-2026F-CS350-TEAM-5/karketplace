/**
 * Cursor (keyset) pagination for the `page` routes.
 *
 * A list is ordered by a fixed list of keys ending in a unique one (normally `id`). The cursor is
 * the key values of the last row sent, base64url JSON; the next page is the rows strictly after
 * it in that order. Repositories use it like this:
 *
 *   const order = [{ field: 'createdAt', direction: 'desc', type: 'date' },
 *                  { field: 'id', direction: 'asc', type: 'uuid' }] as const satisfies SortKey[];
 *   const after = decodeCursor(query.cursor, order);          // VALIDATION on a bad cursor
 *   const rows = await this.db.listing.findMany({
 *     where: { AND: [filters, keysetWhere(order, after)] },
 *     orderBy: keysetOrderBy(order),
 *     take: query.limit + 1                                    // one extra row = "there is more"
 *   });
 *   return toPage(rows, query.limit, order);
 *
 * Handlers of `page` routes return the `Page<T>`; the interceptor sends it as
 * `{ data: items, page: { nextCursor } }`.
 *
 * A cursor comes back from the client, and its values go into the query as they are, so each key
 * declares a `type` matching its column. `decodeCursor` refuses, with VALIDATION, any value that
 * column could not hold, before a query is built: `uuid` for `@db.Uuid` columns (every model id),
 * `int` for `Int` columns, `date` for `DateTime` columns, `number` for `Float` columns, and the
 * default `string` for text.
 *
 * Two options for lists with several orders over nullable columns:
 * - `nulls: 'last'` on a key: the column may be null and nulls come after every value in either
 *   direction; the cursor carries `null` for them.
 * - A `scope` (normally the sort name) passed to `decodeCursor` and `toPage` is written into the
 *   cursor, so a cursor from another sort is a VALIDATION error instead of a wrong page.
 */
import { PAGE_LIMIT_MAX } from '@karketplace/contracts';
import { validation } from '../errors/app-error.js';

export interface Page<T> {
	items: T[];
	/** Opaque; `null` when there is nothing after this page. */
	nextCursor: string | null;
}

export interface SortKey {
	/** Top-level scalar field of the model (no relations). */
	readonly field: string;
	readonly direction: 'asc' | 'desc';
	/**
	 * How the value round-trips through the cursor, and what a cursor must hold for it:
	 * - `string` (default): text without U+0000, which PostgreSQL text cannot hold;
	 * - `uuid`: a UUID, for `@db.Uuid` columns (every model id);
	 * - `int`: a whole number within PostgreSQL `integer` (-2147483648 to 2147483647);
	 * - `number`: any finite number, for `Float` columns;
	 * - `date`: the time exactly as the cursor writes it (`2026-11-13T10:00:00.000Z`), years 0001
	 *   to 9999.
	 */
	readonly type?: 'string' | 'uuid' | 'int' | 'number' | 'date';
	/** The column is nullable; nulls sort after all values whatever the direction. */
	readonly nulls?: 'last';
}

type KeyValue = string | number | Date | null;

const BAD_CURSOR = 'This page link is not valid.';

/** A UUID as PostgreSQL writes it (Prisma passes it through unchanged). */
const UUID = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;

/** PostgreSQL `integer`. */
const INT_MIN = -2_147_483_648;
const INT_MAX = 2_147_483_647;

/** `Date.prototype.toISOString` for years 0001 to 9999 (it writes `+010000-…` beyond them). */
const ISO_TIME = /^(?!0000)\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/;

export function encodeCursor(values: readonly KeyValue[]): string {
	const plain = values.map((value) => (value instanceof Date ? value.toISOString() : value));
	return Buffer.from(JSON.stringify(plain)).toString('base64url');
}

/**
 * Decode a cursor for `order` (and `scope`, when the list writes one); `null` for the first page.
 * Throws VALIDATION when malformed or written for another scope.
 */
export function decodeCursor(
	cursor: string | undefined,
	order: readonly SortKey[],
	scope?: string
): KeyValue[] | null {
	if (!cursor) return null;
	let raw: unknown;
	try {
		raw = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
	} catch {
		throw validation(BAD_CURSOR);
	}
	if (!Array.isArray(raw)) throw validation(BAD_CURSOR);
	if (scope !== undefined) {
		if (raw[0] !== scope) throw validation(BAD_CURSOR);
		raw = raw.slice(1);
	}
	const values = raw as unknown[];
	if (values.length !== order.length) throw validation(BAD_CURSOR);
	return order.map((key, index) => {
		const value: unknown = values[index];
		if (value === null && key.nulls) return null;
		switch (key.type ?? 'string') {
			case 'int':
				if (!Number.isInteger(value) || (value as number) < INT_MIN || (value as number) > INT_MAX)
					throw validation(BAD_CURSOR);
				return value as number;
			case 'number':
				if (typeof value !== 'number' || !Number.isFinite(value)) throw validation(BAD_CURSOR);
				return value;
			case 'date': {
				// Written back exactly as read, so the string is a real day and time.
				if (typeof value !== 'string' || !ISO_TIME.test(value)) throw validation(BAD_CURSOR);
				const date = new Date(value);
				if (Number.isNaN(date.getTime()) || date.toISOString() !== value)
					throw validation(BAD_CURSOR);
				return date;
			}
			case 'uuid':
				if (typeof value !== 'string' || !UUID.test(value)) throw validation(BAD_CURSOR);
				return value;
			default:
				if (typeof value !== 'string' || value.includes('\u0000')) throw validation(BAD_CURSOR);
				return value;
		}
	});
}

/** Prisma `orderBy` for the keys. */
export function keysetOrderBy(
	order: readonly SortKey[]
): Record<string, 'asc' | 'desc' | { sort: 'asc' | 'desc'; nulls: 'last' }>[] {
	return order.map((key) => ({
		[key.field]: key.nulls ? { sort: key.direction, nulls: key.nulls } : key.direction
	}));
}

/**
 * Prisma `where` selecting rows strictly after `after` in `order`:
 * (k1 > v1) OR (k1 = v1 AND k2 > v2) OR ... with `<` for descending keys. `{}` for page one.
 * A `nulls: 'last'` key after a value v is (k op v OR k IS NULL); after null, nothing follows on
 * that key alone, and equality on it is `k IS NULL`.
 */
export function keysetWhere(order: readonly SortKey[], after: readonly KeyValue[] | null): object {
	if (!after) return {};
	const branches: object[] = [];
	order.forEach((key, index) => {
		const value = after[index];
		if (value === null) return;
		const equal = order.slice(0, index).map((previous, i) => ({ [previous.field]: after[i] }));
		const op = key.direction === 'asc' ? 'gt' : 'lt';
		const beyond = { [key.field]: { [op]: value } };
		const next = key.nulls ? { OR: [beyond, { [key.field]: null }] } : beyond;
		branches.push({ AND: [...equal, next] });
	});
	return { OR: branches };
}

/**
 * Cut the `limit + 1` rows a repository fetched into a page with the next cursor (prefixed with
 * `scope` when given; decode it with the same scope). `limit` is the route query's, which the
 * contract already holds to 1-`PAGE_LIMIT_MAX`; anything else is a bug and throws `RangeError`.
 */
export function toPage<T>(
	rows: readonly T[],
	limit: number,
	order: readonly SortKey[],
	scope?: string
): Page<T> {
	if (!Number.isInteger(limit) || limit < 1 || limit > PAGE_LIMIT_MAX)
		throw new RangeError(`The page size must be an integer from 1 to ${PAGE_LIMIT_MAX}`);
	const items = rows.slice(0, limit);
	const last = items.at(-1);
	if (!(rows.length > limit && last)) return { items, nextCursor: null };
	const values = order.map((key) => (last as Record<string, KeyValue>)[key.field] ?? null);
	return { items, nextCursor: encodeCursor(scope === undefined ? values : [scope, ...values]) };
}

/** Map the items of a page (records to view models) and keep the cursor. */
export function mapPage<T, U>(page: Page<T>, fn: (item: T) => U): Page<U> {
	return { items: page.items.map(fn), nextCursor: page.nextCursor };
}
