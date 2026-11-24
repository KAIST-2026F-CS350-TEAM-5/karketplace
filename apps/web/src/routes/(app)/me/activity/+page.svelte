<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import type { RequestStatus } from '@karketplace/contracts';
	import { createQuery } from '#lib/client/query.svelte.ts';
	import { requestTitle } from '#lib/client/request-board.ts';
	import { searchOption, withSearchParams } from '#lib/client/search-params.ts';
	import { marketAge } from '#lib/components/app/market-age.ts';
	import PageHeader from '#lib/components/app/page-header.svelte';
	import StatePanel from '#lib/components/app/state-panel.svelte';
	import { transactionStatus } from '#lib/components/conversations/exchange-display.ts';
	import ListingStatus from '#lib/components/listings/listing-status.svelte';
	import { Badge } from '#lib/components/ui/badge/index.ts';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { Input } from '#lib/components/ui/input/index.ts';
	import { useGateway } from '#lib/gateway/context.ts';
	import { AlertIcon } from '#lib/icons.ts';

	const tabs = ['listings', 'requests', 'transactions'] as const;
	const labels = {
		listings: 'My listings',
		requests: 'My requests',
		transactions: 'Transaction history'
	};
	const requestStatus: Record<RequestStatus, string> = {
		ACTIVE: 'Active',
		FULFILLED: 'Fulfilled',
		CANCELED: 'Canceled',
		REMOVED: 'Removed'
	};
	const tab = $derived(searchOption(tabs, page.url.searchParams.get('tab')) ?? 'listings');
	const path = resolve('/(app)/me/activity');
	const gateway = useGateway();
	const activity = createQuery(
		gateway,
		() => ['activity'],
		(signal) => gateway.getMyActivity(signal)
	);
	let search = $state('');
	const matching = $derived(
		activity.current.status === 'ready'
			? activity.current.data.transactions.filter((item) =>
					item.listing.title.toLowerCase().includes(search.trim().toLowerCase())
				)
			: []
	);
</script>

<svelte:head><title>My activity · Karketplace</title></svelte:head>

<PageHeader
	title="My activity"
	back={{ href: resolve('/(app)/account'), label: 'Back to account' }}
/>

{#if activity.current.status === 'ready'}
	{@const data = activity.current.data}
	<nav class="market-profile-links mb-5" aria-label="My activity">
		{#each tabs as kind (kind)}
			<a
				href={withSearchParams(path, { tab: kind })}
				aria-current={tab === kind ? 'page' : undefined}
				class="market-profile-link"
				>{labels[kind]} <span class="font-semibold text-primary">{data[kind].length}</span></a
			>
		{/each}
	</nav>
	{#if tab === 'listings'}
		{#if data.listings.length}
			<ul class="market-surface divide-y p-3" aria-label="My listings">
				{#each data.listings as item (item.id)}
					<li class="flex items-center justify-between gap-3 p-2">
						{#if item.status === 'REMOVED'}
							<span class="text-sm wrap-anywhere">{item.title}</span>
						{:else}
							<a
								class="text-sm font-medium wrap-anywhere hover:underline"
								href={resolve('/(app)/listings/[itemId]', { itemId: item.id })}>{item.title}</a
							>
						{/if}
						<ListingStatus status={item.status} />
					</li>
				{/each}
			</ul>
		{:else}
			<p role="status">You have no listings yet.</p>
		{/if}
	{:else if tab === 'requests'}
		{#if data.requests.length}
			<ul class="market-surface divide-y p-3" aria-label="My requests">
				{#each data.requests as item (item.id)}
					<li class="flex items-center justify-between gap-3 p-2">
						{#if item.status === 'REMOVED'}
							<span class="text-sm wrap-anywhere">{requestTitle(item)}</span>
						{:else}
							<a
								class="text-sm font-medium wrap-anywhere hover:underline"
								href={resolve('/(app)/requests/[requestId]', { requestId: item.id })}
								>{requestTitle(item)}</a
							>
						{/if}
						<Badge variant="outline">{requestStatus[item.status]}</Badge>
					</li>
				{/each}
			</ul>
		{:else}
			<p role="status">You have no requests yet.</p>
		{/if}
	{:else}
		{#if data.transactions.length}
			<Input
				class="mb-4 max-w-md"
				type="search"
				aria-label="Search transaction history"
				placeholder="Search by item"
				bind:value={search}
			/>
		{/if}
		{#if matching.length}
			<ul class="market-surface divide-y p-3" aria-label="Transaction history">
				{#each matching as item (item.id)}
					<li>
						<a
							class="market-chat-row justify-between"
							href={resolve('/(app)/transactions/[transactionId]', { transactionId: item.id })}
						>
							<div class="min-w-0 space-y-1 wrap-anywhere">
								<p class="text-sm font-semibold">{item.listing.title}</p>
								<p class="text-xs text-muted-foreground">
									{item.myRole === 'PROVIDER' ? 'To' : 'From'}
									{item.counterpart.displayName}
									· <time datetime={item.updatedAt}>{marketAge(item.updatedAt)}</time>
								</p>
							</div>
							<Badge variant={item.status === 'AGREED' ? 'default' : 'outline'}
								>{transactionStatus[item.status]}</Badge
							>
						</a>
					</li>
				{/each}
			</ul>
		{:else}
			<p role="status">{search.trim() ? 'No matching exchanges.' : 'You have no exchanges yet.'}</p>
		{/if}
	{/if}
{:else if activity.current.status === 'error'}
	<StatePanel
		icon={AlertIcon}
		title="Activity could not be loaded"
		description={activity.current.error.message}
		role="alert"
	>
		<Button onclick={() => void activity.refetch()}>Try again</Button>
	</StatePanel>
{:else}
	<p role="status" class="text-sm text-muted-foreground">Loading your activity…</p>
{/if}
