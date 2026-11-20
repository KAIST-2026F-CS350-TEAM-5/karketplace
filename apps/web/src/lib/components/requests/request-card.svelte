<script lang="ts">
	import { resolve } from '$app/paths';
	import type { ItemRequest, RequestSearch } from '@karketplace/contracts';
	import { requestTitle } from '#lib/client/request-board.ts';
	import { withSearchParams } from '#lib/client/search-params.ts';
	import { CATEGORY_LABELS, CONDITION_LABELS, formatWon } from '#lib/components/app/item-labels.ts';

	let { item, search }: { item: ItemRequest; search: RequestSearch } = $props();
</script>

<article class="relative flex min-w-0 flex-col gap-2 rounded-xl bg-card p-4 hover:bg-accent/45">
	{#if item.category}
		<span class="text-xs text-muted-foreground">{CATEGORY_LABELS[item.category]}</span>
	{/if}
	<h2 class="line-clamp-2 text-base font-semibold wrap-anywhere">
		<a
			href={withSearchParams(
				resolve('/(app)/requests/[requestId]', { requestId: item.id }),
				search
			)}
			class="after:absolute after:inset-0 after:rounded-xl focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-ring focus-visible:after:ring-inset"
			>{requestTitle(item)}</a
		>
	</h2>
	<p class="line-clamp-3 text-sm leading-relaxed wrap-anywhere">{item.description}</p>
	<div class="mt-auto flex flex-wrap gap-x-4 gap-y-1 pt-2 text-xs text-muted-foreground">
		{#if item.maxPrice !== null}<span>Up to {formatWon(item.maxPrice)}</span>{/if}
		{#if item.desiredCondition}<span>{CONDITION_LABELS[item.desiredCondition]}</span>{/if}
		{#if item.deadline}<span>By <time datetime={item.deadline}>{item.deadline}</time></span>{/if}
	</div>
	<p class="text-xs wrap-anywhere text-muted-foreground">{item.requester.displayName}</p>
</article>
