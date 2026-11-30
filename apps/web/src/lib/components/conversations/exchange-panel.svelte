<script lang="ts">
	import { resolve } from '$app/paths';
	import type { ConversationDetail, GatewayError, ProposalInput } from '@karketplace/contracts';
	import { createAction } from '#lib/client/action.svelte.ts';
	import ExchangeGuidance from '#lib/components/app/exchange-guidance.svelte';
	import FormAlert from '#lib/components/app/form-alert.svelte';
	import { Badge } from '#lib/components/ui/badge/index.ts';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { useGateway } from '#lib/gateway/context.ts';
	import type { ProposalReply } from '#lib/gateway/types.ts';
	import ArrangementDetails from './arrangement-details.svelte';
	import { transactionStatus } from './exchange-display.ts';
	import ProposalDialog from './proposal-dialog.svelte';

	type Props = {
		thread: ConversationDetail;
		viewerId: string;
		refresh: () => Promise<void>;
	};

	let { thread, viewerId, refresh }: Props = $props();
	const gateway = useGateway();
	const transaction = $derived(thread.transaction);
	const pending = $derived(transaction?.pending ?? null);
	const active = $derived(transaction?.status === 'PROPOSED' || transaction?.status === 'AGREED');
	const ownProposal = $derived(pending?.proposedBy === viewerId);
	const startedCompletion = $derived(
		!!transaction?.providerConfirmedAt || !!transaction?.receiverConfirmedAt
	);
	const restricted = $derived(
		gateway.session.status === 'authenticated' &&
			gateway.session.user.restrictions.some(({ scope }) => scope === 'ALL' || scope === 'TRANSACT')
	);
	const canOffer = $derived(
		!thread.lock &&
			(active
				? !startedCompletion && (pending ? !ownProposal : transaction?.status === 'AGREED')
				: thread.canStartExchange && transaction?.status !== 'COMPLETED')
	);

	const propose = createAction(gateway, (input: ProposalInput) =>
		gateway.proposeExchange(thread.id, input)
	);
	const reply = createAction(gateway, (id: string, decision: ProposalReply) =>
		gateway.replyToProposal(id, decision)
	);

	async function reconcile(error: GatewayError) {
		if (error.code === 'CONFLICT' || error.code === 'NETWORK') await refresh();
	}

	async function save(input: ProposalInput) {
		reply.reset();
		const result = await propose.submit(input);
		if (result && !result.ok) await reconcile(result.error);
		return result;
	}

	async function respond(id: string, decision: ProposalReply) {
		const result = await reply.submit(id, decision);
		if (result && !result.ok) await reconcile(result.error);
	}
</script>

<section aria-label="Exchange" class="market-surface space-y-3 border p-3 sm:p-4">
	<div class="flex flex-wrap items-center justify-between gap-2">
		<h2 class="text-sm font-semibold">Exchange</h2>
		{#if transaction}
			<Badge variant={transaction.status === 'AGREED' ? 'default' : 'outline'}>
				{transactionStatus[transaction.status]}
			</Badge>
		{/if}
	</div>

	{#if restricted && (canOffer || active)}
		<p class="text-sm text-muted-foreground">
			Your account is restricted from arranging exchanges.
		</p>
	{/if}

	{#if transaction?.agreed}
		<div class="space-y-1 rounded-xl bg-secondary p-3">
			<p class="text-xs font-medium">Agreed time and place</p>
			<ArrangementDetails arrangement={transaction.agreed} />
		</div>
	{/if}

	{#if active && pending}
		{@const proposal = pending}
		<div class="space-y-2 rounded-xl border bg-background p-3">
			<p class="text-xs font-medium text-muted-foreground">
				{ownProposal ? 'Your proposal · waiting for reply' : 'Proposed meetup'}
			</p>
			<ArrangementDetails arrangement={proposal} />
			<div class="flex flex-wrap gap-2">
				{#if ownProposal}
					<Button
						size="sm"
						variant="outline"
						disabled={reply.pending || propose.pending}
						onclick={() => void respond(proposal.id, 'withdraw')}>Withdraw proposal</Button
					>
				{:else}
					<Button
						size="sm"
						disabled={restricted || reply.pending || propose.pending}
						onclick={() => void respond(proposal.id, 'accept')}>Accept</Button
					>
					<Button
						size="sm"
						variant="outline"
						disabled={reply.pending || propose.pending}
						onclick={() => void respond(proposal.id, 'reject')}>Decline</Button
					>
				{/if}
			</div>
		</div>
	{/if}

	{#if reply.error}<FormAlert>{reply.error.message}</FormAlert>{/if}
	{#if canOffer || active}<ExchangeGuidance />{/if}

	<div class="flex flex-wrap items-center gap-2">
		<ProposalDialog
			label={active ? 'Suggest another time or place' : 'Propose a meetup'}
			visible={canOffer}
			disabled={!canOffer || restricted || reply.pending}
			pending={propose.pending}
			base={active ? (pending ?? transaction?.agreed ?? null) : null}
			{save}
		/>
		{#if transaction}
			<Button
				size="sm"
				variant="ghost"
				href={resolve('/(app)/transactions/[transactionId]', { transactionId: transaction.id })}
				>View transaction details</Button
			>
		{/if}
	</div>
</section>
