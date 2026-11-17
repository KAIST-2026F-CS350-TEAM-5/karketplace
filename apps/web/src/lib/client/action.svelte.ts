import { tick } from 'svelte';
import { createMutation, useQueryClient } from '@tanstack/svelte-query';
import type { GatewayError, Result, KarketplaceGateway } from '#lib/gateway/types.ts';
import { GatewayRequestError, principalKey, QUERY_ROOT, toGatewayError } from './query.svelte.ts';

/** Atomic duplicate guard; no retries, reconnect replay, or side effects for a former principal. */
export function createAction<A extends unknown[], T>(
	gateway: KarketplaceGateway,
	run: (...args: A) => Promise<Result<T>>,
	options: { auth?: 'public' | 'user' } = {}
) {
	const queryClient = useQueryClient();
	let pending = $state(false);
	let pendingOwner = $state('');
	let error = $state.raw<GatewayError | null>(null);
	let errorOwner = $state('');
	let sequence = 0;
	const mutation = createMutation<T, GatewayRequestError, { args: A; owner: string }>(() => ({
		retry: false,
		networkMode: 'always',
		mutationFn: async ({ args, owner }) => {
			const result = await run(...args);
			if (owner !== principalKey(gateway))
				throw new GatewayRequestError(
					{ code: 'CONFLICT', message: 'Your account changed. Try again.' },
					owner
				);
			if (!result.ok) throw new GatewayRequestError(result.error, owner);
			return result.data;
		}
	}));
	async function submit(...args: A): Promise<Result<T> | null> {
		const owner = principalKey(gateway);
		if (pending && pendingOwner === owner) return null;
		if (options.auth !== 'public' && gateway.session.status !== 'authenticated') {
			errorOwner = owner;
			error = { code: 'UNAUTHENTICATED', message: 'Sign in to continue.' };
			return { ok: false, error };
		}
		const runId = ++sequence;
		pendingOwner = owner;
		pending = true;
		error = null;
		errorOwner = owner;
		try {
			const data = await mutation.mutateAsync({ args, owner });
			await tick();
			if (owner !== principalKey(gateway))
				throw new GatewayRequestError(
					{ code: 'CONFLICT', message: 'Your account changed. Try again.' },
					owner
				);
			await queryClient.invalidateQueries(
				{ queryKey: [QUERY_ROOT, owner] },
				{ cancelRefetch: false }
			);
			if (owner !== principalKey(gateway))
				throw new GatewayRequestError(
					{ code: 'CONFLICT', message: 'Your account changed. Try again.' },
					owner
				);
			return { ok: true, data };
		} catch (cause) {
			const failure = toGatewayError(cause);
			if (owner === principalKey(gateway) && runId === sequence) {
				error = failure;
				errorOwner = owner;
			}
			return { ok: false, error: failure };
		} finally {
			if (runId === sequence) pending = false;
		}
	}
	return {
		submit,
		get pending() {
			return pending && pendingOwner === principalKey(gateway);
		},
		get error() {
			return errorOwner === principalKey(gateway) ? error : null;
		},
		reset() {
			error = null;
		}
	};
}
