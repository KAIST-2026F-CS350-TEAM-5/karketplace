<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import ConversationBrowser from '#lib/components/conversations/conversation-browser.svelte';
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

{#if page.params.conversationId}
	<div class="market-split market-split--chat">
		<aside class="market-desktop" aria-label="Message inbox"><ConversationBrowser sidebar /></aside>
		<div>{@render children()}</div>
	</div>
{:else}
	{@render children()}
{/if}
