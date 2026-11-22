<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { parseListingSearch, withListingSearch } from '#lib/client/listing-search.ts';
	import { createQuery } from '#lib/client/query.svelte.ts';
	import DesignIcon from '#lib/components/app/design-icon.svelte';
	let { sidebar = false }: { sidebar?: boolean } = $props();
	import PageSkeleton from '#lib/components/app/page-skeleton.svelte';
	import StatePanel from '#lib/components/app/state-panel.svelte';
	import ListingCard from '#lib/components/listings/listing-card.svelte';
	import ListingFilters from '#lib/components/listings/listing-filters.svelte';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { useGateway } from '#lib/gateway/context.ts';
	import { AlertIcon, ShoppingBagIcon } from '#lib/icons.ts';

	const gateway = useGateway();
	const search = $derived(parseListingSearch(page.url.searchParams));
	const filters = $derived({ ...search, cursor: undefined });
	const firstPage = $derived(withListingSearch(resolve('/(app)/listings'), filters));
	const filtered = $derived(firstPage !== resolve('/(app)/listings'));
	const results = createQuery(
		gateway,
		() => ['listings', search],
		(signal) => gateway.searchListings(search, signal)
	);
</script>

<div class="mb-4 flex items-center justify-between gap-3">
	{#if sidebar}<h2 class="market-heading">Listings</h2>{:else}<h1 class="market-heading">
			Listings
		</h1>{/if}
	<a
		href={withListingSearch(resolve('/(app)/listings/new'), search)}
		aria-label="New listing"
		class="shrink-0 rounded-full"><DesignIcon name="add" /></a
	>
</div>

<div class="space-y-4">
	{#key firstPage}
		<ListingFilters applied={filters} />
	{/key}

	{#if results.current.status === 'error'}
		<StatePanel
			icon={AlertIcon}
			title="Listings could not be loaded"
			description={results.current.error.message}
			role="alert"
		>
			<Button variant="outline" onclick={() => void results.refetch()}>Try again</Button>
			{#if search.cursor}<Button variant="ghost" href={firstPage}>First page</Button>{/if}
		</StatePanel>
	{:else if results.current.status === 'ready'}
		{@const items = results.current.data.data}
		{@const nextCursor = results.current.data.page.nextCursor}
		{#if items.length}
			<p class="text-sm text-muted-foreground" role="status">
				{items.length}
				{items.length === 1 ? 'listing' : 'listings'} on this page
			</p>
			<div class="market-results" aria-busy={results.refreshing}>
				{#each items as listing (listing.id)}
					<ListingCard {listing} {search} />
				{/each}
			</div>
		{:else}
			<StatePanel
				icon={ShoppingBagIcon}
				title={filtered ? 'No matching listings' : 'No listings on this page'}
				description={filtered ? 'Try a different keyword or change the filters.' : undefined}
			/>
		{/if}

		{#if search.cursor || (nextCursor && nextCursor !== search.cursor)}
			<nav aria-label="Listing pages" class="flex flex-wrap justify-end gap-2">
				{#if search.cursor}<Button href={firstPage} variant="outline">First page</Button>{/if}
				{#if nextCursor && nextCursor !== search.cursor}
					<Button
						href={withListingSearch(resolve('/(app)/listings'), { ...search, cursor: nextCursor })}
						>Next page</Button
					>
				{/if}
			</nav>
		{/if}
	{:else}
		<PageSkeleton variant="listing-grid" label="Loading listings" />
	{/if}
</div>
