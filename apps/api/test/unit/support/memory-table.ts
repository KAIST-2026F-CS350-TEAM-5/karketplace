/**
 * An in-memory stand-in for one Prisma model delegate, so unit tests can run the real Prisma
 * adapters without PostgreSQL. It answers the query shapes those adapters send, as PostgreSQL
 * would, and throws on any other shape, so a new query cannot pass a test by accident:
 *
 * - `where`: a value (null included), `equals`, `in`, `notIn`, `gt`, `gte`, `lt`, `lte`,
 *   `contains` (with `mode: 'insensitive'`) as LIKE '%…%' with `\` escapes, `AND` and `OR` lists;
 * - `orderBy`: one key or a list, `asc` / `desc` or `{ sort, nulls }`; without `nulls`, nulls
 *   come last ascending and first descending, as in PostgreSQL;
 * - `take`; `select` and `include` of declared relations, each with a `select` of scalar fields;
 * - `data`: values, `{ increment }`, and objects only in the fields declared as JSON;
 * - `update` of the row a `where` of exactly `{ id }` names, with Prisma's P2025 when there is
 *   none; `updateMany` and `updateManyAndReturn` of every row a `where` matches. Each sets the
 *   table's `@updatedAt` field, when one is declared, unless `data` sets it.
 *
 * What PostgreSQL itself decides is not modelled: column types and ranges, constraints and
 * foreign keys, collations (strings compare by UTF-16 code unit here), row locks and isolation.
 */

export type Row = Record<string, unknown>;
export type Where = Record<string, unknown>;
type Direction = 'asc' | 'desc';
type Nulls = 'first' | 'last';
export type OrderBy = Record<string, Direction | { sort: Direction; nulls?: Nulls }>;
type Selection = Record<string, unknown>;

function unsupported(what: string): never {
	throw new Error(`MemoryTable: unsupported ${what}`);
}

function allowOnly(args: object, keys: readonly string[], call: string): void {
	for (const key of Object.keys(args)) {
		if (!keys.includes(key)) unsupported(`${call} argument "${key}"`);
	}
}

function isObject(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !(value instanceof Date);
}

function same(a: unknown, b: unknown): boolean {
	if (a instanceof Date && b instanceof Date) return a.getTime() === b.getTime();
	return a === b;
}

function compare(a: unknown, b: unknown): number {
	const x = a instanceof Date ? a.getTime() : (a as number | string);
	const y = b instanceof Date ? b.getTime() : (b as number | string);
	return x < y ? -1 : x > y ? 1 : 0;
}

const literal = (c: string) => c.replace(/[.*+?^${}()|[\]\\/-]/g, '\\$&');

/** PostgreSQL (I)LIKE '%pattern%': `%` and `_` are wildcards, `\` makes the next one literal. */
function containsLike(value: unknown, pattern: string, insensitive: boolean): boolean {
	if (typeof value !== 'string') return false;
	let source = '';
	for (let i = 0; i < pattern.length; i++) {
		const c = pattern[i]!;
		if (c === '\\' && i + 1 < pattern.length) source += literal(pattern[++i]!);
		else if (c === '%') source += '.*';
		else if (c === '_') source += '.';
		else source += literal(c);
	}
	return new RegExp(source, insensitive ? 'is' : 's').test(value);
}

function matchesField(value: unknown, condition: unknown): boolean {
	if (!isObject(condition)) return same(value, condition);
	if ('mode' in condition && !('contains' in condition)) unsupported('"mode" without "contains"');
	return Object.entries(condition).every(([op, operand]) => {
		switch (op) {
			case 'equals':
				return same(value, operand);
			case 'in':
				return (operand as unknown[]).some((item) => same(value, item));
			case 'notIn':
				return !(operand as unknown[]).some((item) => same(value, item));
			case 'gt':
				return value !== null && compare(value, operand) > 0;
			case 'gte':
				return value !== null && compare(value, operand) >= 0;
			case 'lt':
				return value !== null && compare(value, operand) < 0;
			case 'lte':
				return value !== null && compare(value, operand) <= 0;
			case 'contains':
				return containsLike(value, operand as string, condition.mode === 'insensitive');
			case 'mode':
				return true;
			default:
				return unsupported(`filter "${op}"`);
		}
	});
}

/** Whether `row` satisfies a Prisma `where`. */
export function matches(row: Row, where: Where | undefined): boolean {
	if (!where) return true;
	return Object.entries(where).every(([key, condition]) => {
		if (key === 'AND' || key === 'OR') {
			if (!Array.isArray(condition)) unsupported(`${key} that is not a list`);
			const parts = condition as Where[];
			return key === 'AND'
				? parts.every((part) => matches(row, part))
				: parts.some((part) => matches(row, part));
		}
		if (key === 'NOT') unsupported('NOT');
		return matchesField(row[key], condition);
	});
}

/** `rows` in the order of a Prisma `orderBy`. */
function sortRows<T extends Row>(rows: readonly T[], orderBy: OrderBy | OrderBy[] = []): T[] {
	const keys = (Array.isArray(orderBy) ? orderBy : [orderBy]).map((entry) => {
		const fields = Object.entries(entry);
		if (fields.length !== 1) unsupported('orderBy entry that does not name one field');
		const [field, how] = fields[0]!;
		if (typeof how === 'string')
			return { field, sort: how, nulls: how === 'asc' ? 'last' : 'first' };
		allowOnly(how, ['sort', 'nulls'], 'orderBy');
		return { field, sort: how.sort, nulls: how.nulls ?? (how.sort === 'asc' ? 'last' : 'first') };
	});
	return [...rows].sort((a, b) => {
		for (const { field, sort, nulls } of keys) {
			const x = a[field] ?? null;
			const y = b[field] ?? null;
			if (x === null || y === null) {
				if (x === y) continue;
				return (x === null) === (nulls === 'last') ? 1 : -1;
			}
			const order = compare(x, y);
			if (order !== 0) return sort === 'asc' ? order : -order;
		}
		return 0;
	});
}

function pick(row: Row, select: unknown, call: string): Row {
	if (!isObject(select)) return unsupported(`${call} that is not an object`);
	const picked: Row = {};
	for (const [field, wanted] of Object.entries(select)) {
		if (wanted !== true) unsupported(`${call} of "${field}" that is not \`true\``);
		if (!(field in row)) unsupported(`${call} of unknown field "${field}"`);
		picked[field] = row[field];
	}
	return picked;
}

export interface MemoryTableOptions<T extends Row> {
	/** Relations `include` may name: the related row of `row`, or null. */
	relations?: Record<string, (row: T) => Row | null>;
	/** Fields that hold JSON, so `data` may put an object in them. */
	json?: readonly string[];
	/** The field the schema marks `@updatedAt`: Prisma sets it to the time of every update. */
	updatedAt?: keyof T & string;
}

/** One model delegate: the calls the repositories make, with Prisma's answers. */
export class MemoryTable<T extends Row> {
	rows: T[] = [];

	constructor(
		private readonly defaults: () => Partial<T>,
		private readonly options: MemoryTableOptions<T> = {}
	) {}

	/** A row straight in the table (defaults filled in), as a test fixture. */
	insert(fields: Partial<T>): T {
		const set = Object.entries(fields).filter(([, value]) => value !== undefined);
		const row = { ...this.defaults(), ...Object.fromEntries(set) } as T;
		this.rows.push(row);
		return structuredClone(row);
	}

	find(where: Where): T | undefined {
		const row = this.rows.find((r) => matches(r, where));
		return row && structuredClone(row);
	}

	async create(args: { data: Partial<T> }): Promise<T> {
		allowOnly(args, ['data'], 'create');
		this.checkData(args.data);
		return this.insert(args.data);
	}

	async findUnique(args: { where: Where; select?: Selection; include?: Selection }) {
		allowOnly(args, ['where', 'select', 'include'], 'findUnique');
		const row = this.find(args.where);
		return row ? this.shape(row, args) : null;
	}

	async findFirst(args: { where: Where; select?: Selection; include?: Selection }) {
		allowOnly(args, ['where', 'select', 'include'], 'findFirst');
		const row = this.find(args.where);
		return row ? this.shape(row, args) : null;
	}

	async findMany(
		args: {
			where?: Where;
			orderBy?: OrderBy | OrderBy[];
			take?: number;
			select?: Selection;
			include?: Selection;
		} = {}
	) {
		allowOnly(args, ['where', 'orderBy', 'take', 'select', 'include'], 'findMany');
		const found = sortRows(
			this.rows.filter((r) => matches(r, args.where)),
			args.orderBy
		);
		const taken = args.take === undefined ? found : found.slice(0, args.take);
		return taken.map((row) => this.shape(structuredClone(row), args));
	}

	/** The row of the id `where` names, changed; what Prisma throws (P2025) when there is none. */
	async update(args: { where: Where; data: Row }): Promise<T> {
		allowOnly(args, ['where', 'data'], 'update');
		const keys = Object.keys(args.where);
		if (keys.length !== 1 || typeof args.where.id !== 'string') {
			unsupported('update whose where is not exactly { id }');
		}
		const [row] = this.write(args.where, args.data);
		if (!row) {
			throw Object.assign(new Error('No record was found for an update.'), {
				name: 'PrismaClientKnownRequestError',
				code: 'P2025'
			});
		}
		return row;
	}

	async updateMany(args: { where: Where; data: Row }): Promise<{ count: number }> {
		allowOnly(args, ['where', 'data'], 'updateMany');
		return { count: this.write(args.where, args.data).length };
	}

	/** Every row `where` matches, changed, as it is now. */
	async updateManyAndReturn(args: { where: Where; data: Row }): Promise<T[]> {
		allowOnly(args, ['where', 'data'], 'updateManyAndReturn');
		return this.write(args.where, args.data);
	}

	/** Apply `data` (and `@updatedAt`) to every row `where` matches; copies of the changed rows. */
	private write(where: Where, data: Row): T[] {
		this.checkData(data, ['increment']);
		const stamp = this.options.updatedAt;
		const change = stamp && data[stamp] === undefined ? { ...data, [stamp]: new Date() } : data;
		const changed: T[] = [];
		this.rows = this.rows.map((row) => {
			if (!matches(row, where)) return row;
			const next = this.applyData(row, change);
			changed.push(structuredClone(next));
			return next;
		});
		return changed;
	}

	private checkData(data: Row, operations: readonly string[] = []): void {
		for (const [field, value] of Object.entries(data)) {
			if (!isObject(value) || this.options.json?.includes(field)) continue;
			const keys = Object.keys(value);
			if (keys.length !== 1 || !operations.includes(keys[0]!)) {
				unsupported(`write of ${JSON.stringify(value)} to "${field}"`);
			}
		}
	}

	private applyData(row: T, data: Row): T {
		const next: Row = { ...row };
		for (const [field, value] of Object.entries(data)) {
			if (value === undefined) continue;
			next[field] =
				isObject(value) && 'increment' in value && !this.options.json?.includes(field)
					? (row[field] as number) + Number(value.increment)
					: value;
		}
		return next as T;
	}

	/** Apply `select` or `include` to a copy of a stored row. */
	private shape(row: T, args: { select?: Selection; include?: Selection }): Row {
		if (args.select && args.include) unsupported('select together with include');
		if (args.select) return pick(row, args.select, 'select');
		if (!args.include) return row;
		const shaped: Row = { ...row };
		for (const [name, spec] of Object.entries(args.include)) {
			const related = this.options.relations?.[name];
			if (!related) unsupported(`include of "${name}"`);
			if (!isObject(spec)) unsupported(`include of "${name}" without a select`);
			allowOnly(spec, ['select'], `include of "${name}"`);
			const target = related(row);
			shaped[name] = target ? pick(target, spec.select, `select in "${name}"`) : null;
		}
		return shaped;
	}
}
