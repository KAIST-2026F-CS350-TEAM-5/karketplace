<script lang="ts">
	import { onDestroy, untrack, type Snippet } from 'svelte';
	import { QueryClientProvider } from '@tanstack/svelte-query';
	import { setGatewayContext } from '#lib/gateway/context.ts';
	import type { KarketplaceGateway } from '#lib/gateway/types.ts';
	import { createAppQueryClient, principalKey, QUERY_ROOT } from '#lib/client/query.svelte.ts';

	let { gateway, children }: { gateway: KarketplaceGateway; children: Snippet } = $props();
	// A provider owns one stable gateway; session views change on that instance.
	const instance = untrack(() => gateway);
	setGatewayContext(instance);
	const client = createAppQueryClient();
	let lastOwner = principalKey(instance);
	let lastRevision = instance.revision;
	$effect(() => {
		const owner = principalKey(instance);
		if (owner === lastOwner) return;
		lastOwner = owner;
		lastRevision = untrack(() => instance.revision);
		untrack(() => {
			const predicate = (query: { queryKey: readonly unknown[] }) =>
				query.queryKey[0] === QUERY_ROOT && query.queryKey[1] !== owner;
			void client.cancelQueries({ predicate });
			client.removeQueries({ predicate });
		});
	});
	$effect(() => {
		const revision = instance.revision;
		if (revision === lastRevision) return;
		lastRevision = revision;
		untrack(
			() => void client.invalidateQueries({ queryKey: [QUERY_ROOT, principalKey(instance)] })
		);
	});
	onDestroy(() => {
		instance.dispose();
		client.clear();
	});
</script>

<QueryClientProvider {client}>{@render children()}</QueryClientProvider>
