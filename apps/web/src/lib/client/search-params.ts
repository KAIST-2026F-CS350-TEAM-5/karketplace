import type { ResolvedPathname } from '$app/types';

export const searchOption = <T extends string>(options: readonly T[], value: string | null) =>
	options.find((option) => option === value);

export function withSearchParams(path: ResolvedPathname, search: object): ResolvedPathname {
	const params = new URLSearchParams();
	for (const [key, value] of Object.entries(search)) {
		if (value !== undefined) params.set(key, String(value));
	}
	return params.size ? ((path + '?' + params) as ResolvedPathname) : path;
}
