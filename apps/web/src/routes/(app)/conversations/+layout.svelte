<script lang="ts">
	import { page } from '$app/state';
	import ConversationBrowser from '#lib/components/conversations/conversation-browser.svelte';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();
</script>

{#if page.params.conversationId}
	<div class="market-split market-split--chat">
		<aside class="market-desktop" aria-label="Message inbox"><ConversationBrowser sidebar /></aside>
		<div>{@render children()}</div>
	</div>
{:else}
	{@render children()}
{/if}
