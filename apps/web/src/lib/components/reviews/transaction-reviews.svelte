<script lang="ts">
	import { resolve } from '$app/paths';
	import type { TransactionDetail } from '@karketplace/contracts';
	import { createQuery } from '#lib/client/query.svelte.ts';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { useGateway } from '#lib/gateway/context.ts';
	import ReviewList from './review-list.svelte';

	let { transaction }: { transaction: TransactionDetail } = $props();
	const gateway = useGateway();
	const activity = createQuery(
		gateway,
		() => ['activity'],
		(signal) => gateway.getMyActivity(signal)
	);
	const canReview = $derived(
		activity.current.status === 'ready' &&
			activity.current.data.transactions.some(
				(item) => item.id === transaction.id && item.canReview
			)
	);
</script>

<section class="space-y-3" aria-labelledby="transaction-reviews-title">
	<div class="flex flex-wrap items-center justify-between gap-2">
		<h2 id="transaction-reviews-title" class="text-base font-semibold">Reviews</h2>
		{#if canReview}
			<Button
				href={resolve('/(app)/transactions/[transactionId]/review', {
					transactionId: transaction.id
				})}
				size="sm">Write a review</Button
			>
		{/if}
	</div>
	{#if activity.current.status === 'error'}
		<Button variant="outline" size="sm" onclick={() => void activity.refetch()}
			>Retry review eligibility</Button
		>
	{/if}
	<ReviewList reviews={transaction.reviews} />
</section>
