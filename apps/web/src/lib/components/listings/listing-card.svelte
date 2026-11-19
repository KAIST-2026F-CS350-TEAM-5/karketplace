<script lang="ts">
	import { resolve } from '$app/paths';
	import type { Listing, ListingSearch } from '@karketplace/contracts';
	import { withListingSearch } from '#lib/client/listing-search.ts';
	import { CATEGORY_LABELS, CONDITION_LABELS, listingPrice } from './listing-display.ts';
	import ListingPhoto from './listing-photo.svelte';
	import ListingStatus from './listing-status.svelte';

	let { listing, search }: { listing: Listing; search: ListingSearch } = $props();
	const detail = $derived(
		withListingSearch(resolve('/(app)/listings/[itemId]', { itemId: listing.id }), search)
	);
</script>

<article
	class="relative flex min-w-0 flex-col overflow-hidden rounded-xl bg-card hover:bg-accent/45"
>
	<ListingPhoto image={listing.images[0]} class="aspect-[4/3]" />
	<div class="flex flex-1 flex-col items-start gap-2 p-3 sm:p-4">
		<h2 class="line-clamp-2 text-sm leading-snug font-semibold wrap-anywhere">
			<a
				href={detail}
				class="after:absolute after:inset-0 after:rounded-xl focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-ring focus-visible:after:ring-inset"
				>{listing.title}</a
			>
		</h2>
		<p class="font-semibold">{listingPrice(listing)}</p>
		<p class="mt-auto text-xs leading-relaxed text-muted-foreground">
			{CATEGORY_LABELS[listing.category]} · {CONDITION_LABELS[listing.condition]}
		</p>
		<ListingStatus status={listing.status} />
	</div>
</article>
