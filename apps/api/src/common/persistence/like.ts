/**
 * Make `%`, `_` and backslash literal in a LIKE pattern (Postgres' default escape is backslash).
 * Prisma's `contains` / `startsWith` pass the text into LIKE without escaping it.
 */
export function escapeLike(text: string): string {
	return text.replace(/[\\%_]/g, (c) => `\\${c}`);
}
