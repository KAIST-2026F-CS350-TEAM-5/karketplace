<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { parseListingSearch, withListingSearch } from '#lib/client/listing-search.ts';
	import { createQuery } from '#lib/client/query.svelte.ts';
	import DesignIcon from '#lib/components/app/design-icon.svelte';
	import Icon from '#lib/components/app/icon.svelte';
	import ExchangeGuidance from '#lib/components/app/exchange-guidance.svelte';
	import { marketAge } from '#lib/components/app/market-age.ts';
	import PageHeader from '#lib/components/app/page-header.svelte';
	import PageSkeleton from '#lib/components/app/page-skeleton.svelte';
	import StatePanel from '#lib/components/app/state-panel.svelte';
	import OpenListingConversation from '#lib/components/conversations/open-listing-conversation.svelte';
	import {
		CATEGORY_LABELS,
		CONDITION_LABELS,
		EXCHANGE_TYPE_LABELS,
		listingPrice
	} from '#lib/components/listings/listing-display.ts';
	import ListingGallery from '#lib/components/listings/listing-gallery.svelte';
	import ListingOwnerActions from '#lib/components/listings/listing-owner-actions.svelte';
	import ListingStatus from '#lib/components/listings/listing-status.svelte';
	import ReportDialog from '#lib/components/reports/report-dialog.svelte';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { useGateway } from '#lib/gateway/context.ts';
	import { AlertIcon, ShoppingBagIcon, XMarkIcon } from '#lib/icons.ts';

	const gateway = useGateway();
	const id = $derived(page.params.itemId ?? '');
	const session = $derived(gateway.session);
	const search = $derived(parseListingSearch(page.url.searchParams));
	const back = $derived({
		href: withListingSearch(resolve('/(app)/listings'), search),
		label: 'Back to listings'
	});
	const listing = createQuery(
		gateway,
		() => ['listing', id],
		(signal) => gateway.getListing(id, signal)
	);
</script>

<svelte:head>
	<title>{listing.current.data?.title ?? 'Listing'} · Karketplace</title>
</svelte:head>

{#if listing.current.status === 'error'}
	{@const unavailable = listing.current.error.code === 'NOT_FOUND'}
	<PageHeader title={unavailable ? 'Listing unavailable' : 'Listing could not be loaded'} {back} />
	<StatePanel
		icon={unavailable ? ShoppingBagIcon : AlertIcon}
		title={listing.current.error.message}
		role="alert"
	>
		{#if !unavailable}
			<Button variant="outline" onclick={() => void listing.refetch()}>Try again</Button>
		{/if}
	</StatePanel>
{:else if listing.current.status === 'ready'}
	{@const item = listing.current.data}
	<div class="market-surface overflow-hidden">
		<div class="relative">
			{#key item.id}<ListingGallery images={item.images} title={item.title} />{/key}
			<a
				href={back.href}
				aria-label={back.label}
				title={back.label}
				class="absolute top-3 left-3 inline-flex size-8 items-center justify-center rounded-full bg-white text-black shadow-sm hover:bg-accent focus-visible:outline-2 focus-visible:outline-ring"
			>
				<Icon icon={XMarkIcon} class="size-4" />
			</a>
		</div>
		<div class="flex flex-wrap items-center gap-3 border-b px-5 py-3">
			<DesignIcon name="avatar" />
			<div class="min-w-0">
				<a
					class="block font-semibold wrap-anywhere hover:underline"
					href={resolve('/(app)/users/[userId]', { userId: item.owner.id })}
					>{item.owner.displayName}</a
				>
				<time datetime={item.createdAt} class="text-sm text-muted-foreground"
					>{marketAge(item.createdAt)}</time
				>
			</div>
			{#if session.status === 'authenticated' && session.user.id !== item.owner.id && item.status !== 'REMOVED'}
				<div class="ml-auto">
					{#key item.id}<ReportDialog
							targetType="LISTING"
							targetId={item.id}
							targetLabel={item.title}
						/>{/key}
				</div>
			{/if}
		</div>
		<div class="min-w-0 space-y-4 p-5">
			<div class="space-y-2">
				<h1 class="text-2xl leading-tight font-bold wrap-anywhere">{item.title}</h1>
				<p class="text-2xl font-bold">{listingPrice(item)}</p>
				<div class="flex flex-wrap items-center gap-2">
					<ListingStatus status={item.status} />
					<span class="text-sm text-muted-foreground"
						>{EXCHANGE_TYPE_LABELS[item.exchangeType]}</span
					>
				</div>
			</div>
			<dl class="grid grid-cols-2 gap-4 text-sm">
				<div>
					<dt class="text-muted-foreground">Category</dt>
					<dd>{CATEGORY_LABELS[item.category]}</dd>
				</div>
				<div>
					<dt class="text-muted-foreground">Condition</dt>
					<dd>{CONDITION_LABELS[item.condition]}</dd>
				</div>
			</dl>
			<section class="space-y-2">
				<h2 class="sr-only">Description</h2>
				<p class="leading-relaxed wrap-anywhere whitespace-pre-line text-muted-foreground">
					{item.description}
				</p>
			</section>
			{#if session.status === 'authenticated' && session.user.id === item.owner.id}
				{#key item.id}
					<ListingOwnerActions listing={item} {search} />
				{/key}
			{:else if item.status === 'AVAILABLE'}
				<ExchangeGuidance />
				{#key item.id}
					<OpenListingConversation
						listingId={item.id}
						label={item.exchangeType === 'SALE' ? 'Message seller' : 'Message giver'}
					/>
				{/key}
			{/if}
		</div>
	</div>
{:else}
	<PageSkeleton variant="listing-detail" label="Loading listing" />
{/if}
