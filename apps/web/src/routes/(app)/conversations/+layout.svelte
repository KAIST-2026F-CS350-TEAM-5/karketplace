<script lang="ts">
	import { resolve } from '$app/paths';
	import { useQueryClient } from '@tanstack/svelte-query';
	import { principalKey, QUERY_ROOT } from '#lib/client/query.svelte.ts';
	import { useGateway } from '#lib/gateway/context.ts';
	import { subscribeConversationUpdates } from '#lib/gateway/conversation-updates.ts';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();
	const gateway = useGateway();
	const client = useQueryClient();
	const account = $derived(
		gateway.session.status === 'authenticated' ? principalKey(gateway) : null
	);

	$effect(() => {
		if (!account) return;
		const key = [QUERY_ROOT, account, 'conversations'];
		const refresh = () => void client.invalidateQueries({ queryKey: key });
		return subscribeConversationUpdates(
			resolve('/').replace(/\/$/, '') + '/ws',
			(event) => {
				if (event.type === 'session.revoked') {
					void gateway.refreshSession();
					return;
				}
				if (event.type === 'account.updated') {
					refresh();
					return;
				}
				void client.invalidateQueries({ queryKey: [...key, 'list'] });
				if ('conversationId' in event)
					void client.invalidateQueries({ queryKey: [...key, 'thread', event.conversationId] });
			},
			refresh
		);
	});
</script>

{@render children()}
