<script lang="ts">
	import { tick } from 'svelte';
	import { resolve } from '$app/paths';
	import type { Listing, ListingSearch } from '@karketplace/contracts';
	import { createAction } from '#lib/client/action.svelte.ts';
	import { isListingEditable, postingRestriction } from '#lib/client/listing-editor.ts';
	import { withListingSearch } from '#lib/client/listing-search.ts';
	import FormAlert from '#lib/components/app/form-alert.svelte';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { useGateway } from '#lib/gateway/context.ts';

	let { listing, search }: { listing: Listing; search: ListingSearch } = $props();
	const gateway = useGateway();
	const session = $derived(gateway.session);
	const restriction = $derived(
		postingRestriction(session.status === 'authenticated' ? session.user : undefined)
	);
	type Choice = 'complete' | 'remove';
	let choice = $state<Choice | null>(null);
	let confirmation = $state<HTMLElement>();
	let heading = $state<HTMLHeadingElement>();
	let trigger: HTMLElement | null = null;
	const action = createAction(gateway, (id: string, change: Choice) =>
		change === 'remove' ? gateway.removeListing(id) : gateway.completeListingExternally(id)
	);

	async function choose(next: Choice, target: EventTarget | null) {
		action.reset();
		choice = next;
		trigger = target instanceof HTMLElement ? target : null;
		await tick();
		confirmation?.querySelector('button')?.focus();
	}

	async function cancel() {
		action.reset();
		choice = null;
		await tick();
		trigger?.focus();
	}

	async function confirm() {
		if (!choice) return;
		const result = await action.submit(listing.id, choice);
		if (!result?.ok) return;
		choice = null;
		await tick();
		heading?.focus();
	}
</script>

<section aria-labelledby="listing-owner-heading" class="space-y-3 rounded-xl bg-card p-4">
	<h2 id="listing-owner-heading" bind:this={heading} tabindex="-1" class="font-semibold">
		Manage listing
	</h2>
	{#if listing.status === 'REMOVED'}
		<p class="text-sm text-muted-foreground">
			This listing was removed and is hidden from other students.
		</p>
	{:else}
		{#if listing.completedExternally}
			<p class="text-sm text-muted-foreground">
				You marked this item as exchanged outside Karketplace.
			</p>
		{/if}
		{#if restriction && isListingEditable(listing.status)}
			<p class="text-sm text-muted-foreground">Editing is restricted for your account.</p>
		{/if}
		<div class="flex flex-wrap gap-2">
			{#if isListingEditable(listing.status) && !restriction}
				<Button
					href={withListingSearch(
						resolve('/(app)/listings/[itemId]/edit', { itemId: listing.id }),
						search
					)}
					variant="outline"
					disabled={action.pending}>Edit listing</Button
				>
			{/if}
			{#if listing.status === 'AVAILABLE'}
				<Button
					variant="outline"
					disabled={action.pending}
					onclick={(event) => choose('complete', event.currentTarget)}
					>Mark completed elsewhere</Button
				>
			{/if}
			<Button
				variant="destructive"
				disabled={action.pending}
				onclick={(event) => choose('remove', event.currentTarget)}>Remove listing</Button
			>
		</div>
	{/if}

	{#if choice}
		<div
			bind:this={confirmation}
			role="group"
			aria-labelledby="listing-confirm-heading"
			class="space-y-2 rounded-lg bg-background p-3"
			aria-busy={action.pending}
		>
			<h3 id="listing-confirm-heading" class="text-sm font-semibold">
				{choice === 'remove' ? 'Remove this listing?' : 'Mark as completed elsewhere?'}
			</h3>
			<p class="text-sm text-muted-foreground">
				{#if choice === 'complete'}
					Use this when the item was exchanged outside Karketplace. Pending proposals will be
					canceled.
				{:else if listing.status === 'RESERVED'}
					The reservation will be canceled and the listing will be removed from marketplace results.
				{:else}
					The listing will be removed from marketplace results.
				{/if}
			</p>
			{#if action.error}<FormAlert>{action.error.message}</FormAlert>{/if}
			<div class="flex flex-wrap gap-2">
				<Button variant="outline" disabled={action.pending} onclick={cancel}>Cancel</Button>
				<Button
					variant={choice === 'remove' ? 'destructive' : 'default'}
					disabled={action.pending}
					onclick={confirm}
				>
					{action.pending
						? 'Updating…'
						: choice === 'remove'
							? 'Confirm removal'
							: 'Confirm completion'}
				</Button>
			</div>
		</div>
	{/if}
</section>
