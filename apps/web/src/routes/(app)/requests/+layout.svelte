<script lang="ts">
	import { page } from '$app/state';
	import Browser from '#lib/components/requests/request-browser.svelte';
	import type { LayoutProps } from './$types';
	let { children }: LayoutProps = $props();
	const detail = $derived(page.route.id === '/(app)/requests/[requestId]');
</script>

{#if detail}
	<div class="market-split">
		<aside class="market-desktop" aria-label="Requests browser"><Browser sidebar /></aside>
		<section class="market-detail-panel" aria-label="Request details">{@render children()}</section>
	</div>
{:else}
	{@render children()}
{/if}
