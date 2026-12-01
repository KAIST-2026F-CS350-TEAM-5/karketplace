<script lang="ts">
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import type { Listing, ListingSearch } from '@karketplace/contracts';
	import { withListingSearch } from '#lib/client/listing-search.ts';
	import { CATEGORY_LABELS, CONDITION_LABELS, listingPrice } from './listing-display.ts';
	import { marketAge } from '#lib/components/app/market-age.ts';
	import ListingPhoto from './listing-photo.svelte';
	import ListingStatus from './listing-status.svelte';

	let { listing, search }: { listing: Listing; search: ListingSearch } = $props();
	const detail = $derived(
		withListingSearch(resolve('/(app)/listings/[itemId]', { itemId: listing.id }), search)
	);
</script>

<article class="market-result">
	<ListingPhoto image={listing.images[0]} class="market-result-image" />
	<div class="market-result-copy">
		<h2 class="line-clamp-2 leading-snug font-semibold wrap-anywhere">
			<a
				href={detail}
				data-sveltekit-reset={page.route.id === '/(app)/listings/[itemId]' ? false : undefined}
				aria-current={page.params.itemId === listing.id ? 'page' : undefined}
				class="after:absolute after:inset-0 after:rounded-xl focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-ring focus-visible:after:ring-inset"
				>{listing.title}</a
			>
		</h2>
		<p
			class={listing.exchangeType === 'GIVEAWAY'
				? 'rounded-lg bg-secondary px-2 py-1 text-sm font-semibold text-primary'
				: 'market-result-price'}
		>
			{listingPrice(listing)}
		</p>
		<time class="text-sm text-muted-foreground" datetime={listing.createdAt}
			>{marketAge(listing.createdAt)}</time
		>
		<p class="mt-auto text-xs leading-relaxed text-muted-foreground">
			{CATEGORY_LABELS[listing.category]} · {CONDITION_LABELS[listing.condition]}
		</p>
		<ListingStatus status={listing.status} />
	</div>
</article>
