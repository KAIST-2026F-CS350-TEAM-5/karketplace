import { match, resolve } from '$app/paths';
import type { ResolvedPathname } from '$app/types';

/** Keep a local route through the authentication screens without accepting an external URL. */
export function safeReturnPath(value: string | null): string | null {
	if (!value || !value.startsWith('/') || value.startsWith('//') || /[\\\s]/.test(value))
		return null;
	const origin = 'https://karketplace.invalid';
	const url = new URL(value, origin);
	if (url.origin !== origin || url.pathname.startsWith('//')) return null;
	return url.pathname + url.search + url.hash;
}

export function withAuthReturn(path: ResolvedPathname, next: string | null): ResolvedPathname {
	const target = safeReturnPath(next);
	return target ? ((path + '?' + new URLSearchParams({ next: target })) as ResolvedPathname) : path;
}

export async function localAppDestination(
	origin: string,
	value: string | null
): Promise<URL | null> {
	const next = safeReturnPath(value);
	if (!next) return null;
	const target = new URL(next, origin);
	const route = await match(target);
	return route?.id.startsWith('/(app)/') ? target : null;
}

export async function signedInDestination(
	origin: string,
	value: string | null
): Promise<URL | ResolvedPathname> {
	return (await localAppDestination(origin, value)) ?? resolve('/(app)/account');
}
