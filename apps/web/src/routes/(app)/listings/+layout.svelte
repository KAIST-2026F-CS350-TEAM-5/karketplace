<script lang="ts">
	import { page } from '$app/state';
	import Browser from '#lib/components/listings/listing-browser.svelte';
	import type { LayoutProps } from './$types';
	let { children }: LayoutProps = $props();
	const detail = $derived(page.route.id === '/(app)/listings/[itemId]');
</script>

{#if detail}
	<div class="market-split">
		<aside class="market-desktop" aria-label="Listings browser"><Browser sidebar /></aside>
		<section class="market-listing-detail" aria-label="Listing details">
			{@render children()}
		</section>
	</div>
{:else}
	{@render children()}
{/if}
