<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { createQuery } from '#lib/client/query.svelte.ts';
	import StatePanel from '#lib/components/app/state-panel.svelte';
	import ReviewForm from '#lib/components/reviews/review-form.svelte';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { useGateway } from '#lib/gateway/context.ts';
	import { AlertIcon } from '#lib/icons.ts';

	const gateway = useGateway();
	const transactionId = $derived(page.params.transactionId ?? '');
	const back = $derived(resolve('/(app)/transactions/[transactionId]', { transactionId }));
	const transaction = createQuery(
		gateway,
		() => ['transactions', transactionId],
		(signal) => gateway.getTransaction(transactionId, signal)
	);
	const activity = createQuery(
		gateway,
		() => ['activity'],
		(signal) => gateway.getMyActivity(signal)
	);
	const canReview = $derived(
		activity.current.status === 'ready' &&
			activity.current.data.transactions.some((item) => item.id === transactionId && item.canReview)
	);
	const failure = $derived(transaction.current.error ?? activity.current.error);
</script>

<svelte:head><title>Leave a review · Karketplace</title></svelte:head>

<div class="mx-auto max-w-xl">
	{#if failure}
		<StatePanel
			icon={AlertIcon}
			title="Review unavailable"
			description={failure.message}
			role="alert"
		>
			<Button href={back} variant="outline">Back to transaction</Button>
		</StatePanel>
	{:else if transaction.current.status === 'ready' && activity.current.status === 'ready' && gateway.session.status === 'authenticated'}
		{#if transaction.current.data.status === 'COMPLETED' && canReview}
			{#key transactionId}
				<ReviewForm transaction={transaction.current.data} viewerId={gateway.session.user.id} />
			{/key}
		{:else}
			<StatePanel
				icon={AlertIcon}
				title="Review unavailable"
				description="Reviews are available once per participant after the exchange is completed."
			>
				<Button href={back} variant="outline">Back to transaction</Button>
			</StatePanel>
		{/if}
	{:else}
		<p role="status" class="text-sm text-muted-foreground">Loading review form…</p>
	{/if}
</div>
