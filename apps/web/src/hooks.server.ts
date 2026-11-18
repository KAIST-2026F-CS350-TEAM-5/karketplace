import { resolve as path } from '$app/paths';
import { redirect } from '@sveltejs/kit';
import type { Handle } from '@sveltejs/kit/hooks';
import { SESSION_COOKIE } from '@karketplace/contracts';
import { withAuthReturn } from '#lib/client/auth-paths.ts';

export const handle: Handle = async ({ event, resolve }) => {
	if (!event.route.id?.startsWith('/(app)/')) return resolve(event);

	event.setHeaders({ 'cache-control': 'private, no-store' });
	if (!event.cookies.get(SESSION_COOKIE)) {
		const next = event.url.pathname + event.url.search;
		redirect(303, withAuthReturn(path('/(auth)/login'), next));
	}

	// Protected pages load private data in the browser only after the API confirms the cookie.
	return resolve(event);
};
