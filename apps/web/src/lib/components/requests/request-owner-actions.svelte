<script lang="ts">
	import { tick } from 'svelte';
	import { resolve } from '$app/paths';
	import type { ItemRequest, RequestCommand, RequestSearch } from '@karketplace/contracts';
	import { createAction } from '#lib/client/action.svelte.ts';
	import { withSearchParams } from '#lib/client/search-params.ts';
	import FormAlert from '#lib/components/app/form-alert.svelte';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { useGateway } from '#lib/gateway/context.ts';

	let { item, search, canEdit }: { item: ItemRequest; search: RequestSearch; canEdit: boolean } =
		$props();
	const gateway = useGateway();
	const action = createAction(gateway, (id: string, command: RequestCommand) =>
		gateway.changeRequest(id, command)
	);
	const choices = [
		{
			command: 'fulfill',
			label: 'Mark fulfilled',
			question: 'Mark this request fulfilled?',
			confirm: 'Confirm fulfillment'
		},
		{
			command: 'cancel',
			label: 'Cancel request',
			question: 'Cancel this request?',
			confirm: 'Confirm cancellation'
		},
		{
			command: 'remove',
			label: 'Remove request',
			question: 'Remove this request?',
			confirm: 'Confirm removal'
		}
	] as const;
	let selected = $state<(typeof choices)[number]>();
	let heading = $state<HTMLHeadingElement>();
	let confirmation = $state<HTMLElement>();
	let trigger: HTMLElement | null = null;

	async function choose(choice: (typeof choices)[number], target: EventTarget | null) {
		trigger = target instanceof HTMLElement ? target : null;
		action.reset();
		selected = choice;
		await tick();
		confirmation?.querySelector('button')?.focus();
	}

	async function dismiss() {
		selected = undefined;
		action.reset();
		await tick();
		trigger?.focus();
	}

	async function confirm() {
		if (!selected) return;
		if (!(await action.submit(item.id, selected.command))?.ok) return;
		selected = undefined;
		await tick();
		heading?.focus();
	}
</script>

<section aria-labelledby="request-owner-heading" class="space-y-3 rounded-xl bg-card p-4 sm:p-5">
	<h2 id="request-owner-heading" bind:this={heading} tabindex="-1" class="font-semibold">
		Manage request
	</h2>
	{#if item.status !== 'REMOVED'}
		<div class="flex flex-wrap gap-2">
			{#if item.status === 'ACTIVE' && canEdit}
				<Button
					href={withSearchParams(
						resolve('/(app)/requests/[requestId]/edit', { requestId: item.id }),
						search
					)}
					variant="outline"
					disabled={action.pending}>Edit request</Button
				>
			{/if}
			{#each choices as choice (choice.command)}
				{#if item.status === 'ACTIVE' || choice.command === 'remove'}
					<Button
						variant={choice.command === 'remove' ? 'destructive' : 'outline'}
						disabled={action.pending}
						onclick={(event) => choose(choice, event.currentTarget)}>{choice.label}</Button
					>
				{/if}
			{/each}
		</div>
	{/if}
	{#if selected}
		<div
			bind:this={confirmation}
			role="group"
			aria-labelledby="request-confirm-heading"
			aria-busy={action.pending}
			class="space-y-2 rounded-lg bg-background p-3"
		>
			<h3 id="request-confirm-heading" class="text-sm font-semibold">{selected.question}</h3>
			<p class="text-sm text-muted-foreground">
				It will be removed from the active board and stop receiving new responses.
			</p>
			{#if action.error}<FormAlert>{action.error.message}</FormAlert>{/if}
			<div class="flex flex-wrap gap-2">
				<Button variant="outline" disabled={action.pending} onclick={dismiss}>Keep request</Button>
				<Button
					variant={selected.command === 'remove' ? 'destructive' : 'default'}
					disabled={action.pending}
					onclick={confirm}>{action.pending ? 'Updating…' : selected.confirm}</Button
				>
			</div>
		</div>
	{/if}
</section>
