<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { createQuery } from '#lib/client/query.svelte.ts';
	import { parseRequestSearch } from '#lib/client/request-board.ts';
	import { withSearchParams } from '#lib/client/search-params.ts';
	import DesignIcon from '#lib/components/app/design-icon.svelte';
	let { sidebar = false }: { sidebar?: boolean } = $props();
	import PageSkeleton from '#lib/components/app/page-skeleton.svelte';
	import StatePanel from '#lib/components/app/state-panel.svelte';
	import RequestCard from '#lib/components/requests/request-card.svelte';
	import RequestFilters from '#lib/components/requests/request-filters.svelte';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { useGateway } from '#lib/gateway/context.ts';
	import { AlertIcon, ShoppingBagIcon } from '#lib/icons.ts';

	const gateway = useGateway();
	const search = $derived(parseRequestSearch(page.url.searchParams));
	const filters = $derived({ ...search, cursor: undefined });
	const firstPage = $derived(withSearchParams(resolve('/(app)/requests'), filters));
	const results = createQuery(
		gateway,
		() => ['requests', search],
		(signal) => gateway.listRequests(search, signal)
	);
</script>

<div class="mb-4 flex items-center justify-between gap-3">
	{#if sidebar}<h2 class="market-heading">Requests</h2>{:else}<h1 class="market-heading">
			Requests
		</h1>{/if}
	<a
		href={withSearchParams(resolve('/(app)/requests/new'), search)}
		aria-label="New request"
		class="shrink-0 rounded-full"><DesignIcon name="add" /></a
	>
</div>

<div class="space-y-4">
	{#key firstPage}
		<RequestFilters applied={filters} />
	{/key}
	{#if results.current.status === 'error'}
		<StatePanel
			icon={AlertIcon}
			title="Requests could not be loaded"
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
				{items.length === 1 ? 'request' : 'requests'} on this page
			</p>
			<div class="market-results" aria-busy={results.refreshing}>
				{#each items as item (item.id)}<RequestCard {item} {search} />{/each}
			</div>
		{:else}
			<StatePanel
				icon={ShoppingBagIcon}
				title={search.q || search.category || search.desiredCondition
					? 'No matching requests'
					: 'No requests on this page'}
			/>
		{/if}
		{#if search.cursor || (nextCursor && nextCursor !== search.cursor)}
			<nav aria-label="Request pages" class="flex flex-wrap justify-end gap-2">
				{#if search.cursor}<Button href={firstPage} variant="outline">First page</Button>{/if}
				{#if nextCursor && nextCursor !== search.cursor}
					<Button
						href={withSearchParams(resolve('/(app)/requests'), { ...search, cursor: nextCursor })}
						>Next page</Button
					>
				{/if}
			</nav>
		{/if}
	{:else}
		<PageSkeleton variant="request-grid" label="Loading requests" />
	{/if}
</div>
