<script lang="ts">
	import type { Review } from '@karketplace/contracts';
	import { createAction } from '#lib/client/action.svelte.ts';
	import ConfirmAction from '#lib/components/app/confirm-action.svelte';
	import { marketAge } from '#lib/components/app/market-age.ts';
	import { useGateway } from '#lib/gateway/context.ts';

	let { reviews }: { reviews: readonly Review[] } = $props();
	const gateway = useGateway();
	const remove = createAction(gateway, (id: string) => gateway.deleteReview(id));
	let selected = $state<string>();

	function choose(id: string) {
		selected = id;
		remove.reset();
	}
</script>

{#if reviews.length}
	<ul class="divide-y rounded-xl border px-3" aria-label="Reviews">
		{#each reviews as review (review.id)}
			<li class="space-y-2 py-3">
				<div class="flex flex-wrap items-center justify-between gap-2">
					<div class="min-w-0 space-y-1">
						<p class="text-sm font-semibold wrap-anywhere">{review.reviewer.displayName}</p>
						<p class="text-xs text-muted-foreground">
							{review.listingTitle} ·
							<time datetime={review.createdAt}>{marketAge(review.createdAt)}</time>
						</p>
					</div>
					<span class="text-sm font-medium" aria-label={review.rating + ' out of 5 stars'}>
						<span aria-hidden="true" class="text-primary">★</span>
						{review.rating} / 5
					</span>
				</div>
				{#if review.comment}<p class="text-sm wrap-anywhere whitespace-pre-wrap">
						{review.comment}
					</p>{/if}
				{#if gateway.session.status === 'authenticated' && gateway.session.user.id === review.reviewer.id}
					<ConfirmAction
						label="Delete review"
						title="Delete this review?"
						description="It will disappear from the transaction and profile. Each participant may leave one review per exchange."
						confirmLabel="Confirm deletion"
						pending={remove.pending}
						error={selected === review.id ? remove.error?.message : undefined}
						reset={() => choose(review.id)}
						run={async () => !!(await remove.submit(review.id))?.ok}
					/>
				{/if}
			</li>
		{/each}
	</ul>
{:else}
	<p class="text-sm text-muted-foreground">No reviews yet.</p>
{/if}
