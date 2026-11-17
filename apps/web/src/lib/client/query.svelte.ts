import { browser } from '$app/env';
import {
	QueryClient,
	createQuery as createTanstackQuery,
	hashKey,
	type QueryKey
} from '@tanstack/svelte-query';
import type { GatewayError, Result, KarketplaceGateway } from '#lib/gateway/types.ts';

export const QUERY_ROOT = 'karketplace';
export const principalKey = (gateway: KarketplaceGateway): string =>
	`${gateway.principal}:${gateway.session.status === 'authenticated' ? gateway.session.user.id : gateway.session.status}`;
export const privateQueryKey = (
	gateway: KarketplaceGateway,
	parts: readonly unknown[]
): QueryKey => [QUERY_ROOT, principalKey(gateway), ...parts];

export class GatewayRequestError extends Error {
	readonly gatewayError: GatewayError;
	readonly owner: string;
	readonly key: string;
	constructor(error: GatewayError, owner = '', key = '') {
		super(error.message);
		this.name = 'GatewayRequestError';
		this.gatewayError = error;
		this.owner = owner;
		this.key = key;
	}
}

export function toGatewayError(error: unknown): GatewayError {
	return error instanceof GatewayRequestError
		? error.gatewayError
		: { code: 'UNKNOWN', message: 'Something went wrong. Try again.' };
}

/** Call per provider. Never share private records or a QueryClient at module scope. */
export function createAppQueryClient(): QueryClient {
	return new QueryClient({
		defaultOptions: {
			queries: {
				enabled: browser,
				networkMode: 'always',
				staleTime: 30_000,
				gcTime: 300_000,
				retry: false,
				refetchOnWindowFocus: false
			},
			mutations: { retry: false, networkMode: 'always' }
		}
	});
}

export type QueryState<T> =
	| { status: 'idle' | 'loading'; data: undefined; error: undefined }
	| { status: 'ready'; data: T; error: undefined }
	| { status: 'error'; data: undefined; error: GatewayError };
type Scoped<T> = { owner: string; key: string; data: T };

export function createQuery<T>(
	gateway: KarketplaceGateway,
	key: () => readonly unknown[],
	load: (signal: AbortSignal) => Promise<Result<T>>,
	options: { keepPrevious?: boolean } = {}
) {
	const query = createTanstackQuery<Scoped<T>, GatewayRequestError>(() => {
		const owner = principalKey(gateway);
		const queryKey = privateQueryKey(gateway, key());
		const resource = hashKey(queryKey);
		return {
			queryKey,
			enabled: browser && gateway.session.status === 'authenticated',
			queryFn: async ({ signal }) => {
				try {
					const result = await load(signal);
					if (owner !== principalKey(gateway))
						throw new GatewayRequestError(
							{ code: 'CONFLICT', message: 'Your account changed. Try again.' },
							owner,
							resource
						);
					if (!result.ok) throw new GatewayRequestError(result.error, owner, resource);
					return { owner, key: resource, data: result.data };
				} catch (error) {
					throw new GatewayRequestError(toGatewayError(error), owner, resource);
				}
			},
			placeholderData: (previous) =>
				options.keepPrevious && previous?.owner === owner ? previous : undefined
		};
	});
	const current = $derived.by((): QueryState<T> => {
		if (gateway.session.status !== 'authenticated')
			return { status: 'idle', data: undefined, error: undefined };
		const owner = principalKey(gateway);
		const resource = hashKey(privateQueryKey(gateway, key()));
		if (query.isError && query.error.owner === owner && query.error.key === resource)
			return { status: 'error', data: undefined, error: query.error.gatewayError };
		// Check ownership during render too, before observer/effect cleanup can run.
		if (query.data?.owner === owner && (options.keepPrevious || query.data.key === resource))
			return { status: 'ready', data: query.data.data, error: undefined };
		return { status: 'loading', data: undefined, error: undefined };
	});
	return {
		get current() {
			return current;
		},
		get refreshing() {
			return current.status === 'ready' && query.isFetching;
		},
		refetch: async () => {
			if (browser && gateway.session.status === 'authenticated') await query.refetch();
		}
	};
}
