<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { createAction } from '#lib/client/action.svelte.ts';
	import { createQuery } from '#lib/client/query.svelte.ts';
	import { withSearchParams } from '#lib/client/search-params.ts';
	import ConfirmAction from '#lib/components/app/confirm-action.svelte';
	import ExchangeGuidance from '#lib/components/app/exchange-guidance.svelte';
	import PageHeader from '#lib/components/app/page-header.svelte';
	import StatePanel from '#lib/components/app/state-panel.svelte';
	import TransactionReviews from '#lib/components/reviews/transaction-reviews.svelte';
	import ArrangementDetails from '#lib/components/conversations/arrangement-details.svelte';
	import {
		arrangementStatus,
		transactionStatus
	} from '#lib/components/conversations/exchange-display.ts';
	import { Badge } from '#lib/components/ui/badge/index.ts';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { useGateway } from '#lib/gateway/context.ts';
	import { AlertIcon } from '#lib/icons.ts';

	const gateway = useGateway();
	const cancel = createAction(gateway, (id: string) => gateway.cancelTransaction(id));
	const completion = createAction(gateway, (id: string) =>
		gateway.confirmTransactionCompletion(id)
	);
	const id = $derived(page.params.transactionId ?? '');
	const inbox = resolve('/(app)/conversations');
	const transaction = createQuery(
		gateway,
		() => ['transactions', id],
		(signal) => gateway.getTransaction(id, signal)
	);

	async function confirmCompletion(transactionId: string) {
		const result = await completion.submit(transactionId);
		if (!result) return false;
		if (!result.ok && (result.error.code === 'CONFLICT' || result.error.code === 'NETWORK')) {
			await transaction.refetch();
		}
		return result.ok;
	}
</script>

<svelte:head><title>Transaction · Karketplace</title></svelte:head>

<div class="mx-auto max-w-3xl">
	{#if transaction.current.status === 'ready' && gateway.session.status === 'authenticated'}
		{@const details = transaction.current.data}
		{@const isProvider = gateway.session.user.id === details.provider.id}
		{@const other = isProvider ? details.receiver : details.provider}
		{@const myConfirmedAt = isProvider ? details.providerConfirmedAt : details.receiverConfirmedAt}
		{@const otherConfirmedAt = isProvider
			? details.receiverConfirmedAt
			: details.providerConfirmedAt}
		<PageHeader
			title={details.listing.title}
			description={'Exchange with ' + other.displayName}
			back={{
				href: resolve('/(app)/conversations/[conversationId]', {
					conversationId: details.conversationId
				}),
				label: 'Back to conversation'
			}}
		>
			{#snippet meta()}
				<Badge variant={details.status === 'AGREED' ? 'default' : 'outline'}>
					{transactionStatus[details.status]}
				</Badge>
				{#if details.status === 'AGREED'}
					{#if myConfirmedAt && !otherConfirmedAt}
						<span role="status" class="text-sm text-muted-foreground">
							You confirmed the handover. Waiting for {other.displayName}.
						</span>
					{:else if otherConfirmedAt && !myConfirmedAt}
						<span role="status" class="text-sm text-muted-foreground">
							{other.displayName} confirmed the handover.
						</span>
					{/if}
				{/if}
			{/snippet}
			{#snippet actions()}
				<Button
					href={resolve('/(app)/users/[userId]', { userId: other.id })}
					variant="outline"
					size="sm"
				>
					View profile
				</Button>
				<Button
					href={withSearchParams(resolve('/(app)/me/activity'), { tab: 'transactions' })}
					variant="outline"
					size="sm"
				>
					Transaction history
				</Button>
				{#if details.status === 'AGREED' && details.canConfirmCompletion === true && !myConfirmedAt}
					{#key details.id}
						<ConfirmAction
							label="Confirm handover"
							title="Confirm the handover?"
							description="Confirm once you have handed over or received the item."
							confirmLabel="Confirm completion"
							confirmVariant="default"
							pending={completion.pending || cancel.pending}
							error={completion.error?.message}
							reset={completion.reset}
							run={() => confirmCompletion(details.id)}
						/>
					{/key}
				{/if}
				{#if details.status === 'PROPOSED' || details.status === 'AGREED'}
					{#key details.id}
						<ConfirmAction
							label="Cancel exchange"
							title="Cancel this exchange?"
							description={details.status === 'AGREED'
								? 'The reservation is released and the listing becomes available again.'
								: 'The pending proposal will be closed.'}
							confirmLabel="Confirm cancellation"
							pending={cancel.pending || completion.pending}
							error={cancel.error?.message}
							reset={cancel.reset}
							run={async () => !!(await cancel.submit(details.id))?.ok}
						/>
					{/key}
				{/if}
			{/snippet}
		</PageHeader>

		<div class="market-surface space-y-5 p-4 sm:p-6">
			{#if details.status === 'PROPOSED' || details.status === 'AGREED'}<ExchangeGuidance />{/if}
			{#if details.agreed}
				<section aria-labelledby="meetup-title" class="space-y-2 rounded-xl bg-secondary p-4">
					<h2 id="meetup-title" class="text-sm font-semibold">Agreed time and place</h2>
					<ArrangementDetails arrangement={details.agreed} />
				</section>
			{/if}

			<section aria-labelledby="history-title" class="space-y-3">
				<h2 id="history-title" class="text-base font-semibold">Arrangement history</h2>
				{#if details.history.length}
					<ol class="space-y-2">
						{#each [...details.history].reverse() as arrangement (arrangement.id)}
							<li class="flex flex-wrap items-start justify-between gap-3 rounded-xl border p-3">
								<div class="min-w-0 space-y-2">
									<ArrangementDetails {arrangement} />
									<p class="text-xs text-muted-foreground">
										Proposed by
										{arrangement.proposedBy === gateway.session.user.id ? 'you' : other.displayName}
									</p>
								</div>
								<Badge variant="secondary">{arrangementStatus[arrangement.status]}</Badge>
							</li>
						{/each}
					</ol>
				{:else}
					<p class="text-sm text-muted-foreground">No arrangements yet.</p>
				{/if}
			</section>
			{#if details.status === 'COMPLETED'}
				<TransactionReviews transaction={details} />
			{/if}
		</div>
	{:else if transaction.current.status === 'error'}
		<StatePanel
			icon={AlertIcon}
			title="Transaction unavailable"
			description={transaction.current.error.message}
			role="alert"
		>
			<Button href={inbox} variant="outline">Back to messages</Button>
			{#if transaction.current.error.code === 'NETWORK'}
				<Button onclick={() => void transaction.refetch()}>Try again</Button>
			{/if}
		</StatePanel>
	{:else}
		<p role="status" class="p-6 text-sm text-muted-foreground">Loading transaction…</p>
	{/if}
</div>
