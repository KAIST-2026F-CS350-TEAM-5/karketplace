/**
 * Whether a Prisma error is a unique violation (P2002, or Postgres 23505 surfacing through the
 * driver adapter). Used to turn a unique index into the route's own error instead of the generic
 * one: a taken `User.email` into DUPLICATE_EMAIL, the partial index "one AGREED transaction per
 * listing" into CONFLICT.
 */
export function isUniqueViolation(error: unknown): boolean {
	for (let e: unknown = error, depth = 0; e && depth < 5; depth += 1) {
		const candidate = e as { code?: unknown; cause?: unknown; originalCode?: unknown };
		if (candidate.code === 'P2002' || candidate.code === '23505') return true;
		if (candidate.originalCode === '23505') return true;
		e = candidate.cause;
	}
	return false;
}
