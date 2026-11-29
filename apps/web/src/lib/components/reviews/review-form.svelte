<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { tick } from 'svelte';
	import {
		REVIEW_COMMENT_MAX,
		ReviewSchema,
		toFieldErrors,
		type TransactionDetail
	} from '@karketplace/contracts';
	import { createAction } from '#lib/client/action.svelte.ts';
	import FormAlert from '#lib/components/app/form-alert.svelte';
	import FormField from '#lib/components/app/form-field.svelte';
	import PageHeader from '#lib/components/app/page-header.svelte';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { Textarea } from '#lib/components/ui/textarea/index.ts';
	import { useGateway } from '#lib/gateway/context.ts';

	let { transaction, viewerId }: { transaction: TransactionDetail; viewerId: string } = $props();
	const other = $derived(
		viewerId === transaction.provider.id ? transaction.receiver : transaction.provider
	);
	const back = $derived(
		resolve('/(app)/transactions/[transactionId]', { transactionId: transaction.id })
	);
	const gateway = useGateway();
	const save = createAction(gateway, gateway.createReview.bind(gateway));
	const formId = $props.id();
	let rating = $state(0);
	let comment = $state('');
	let errors = $state<Record<string, string>>({});

	async function submit(event: SubmitEvent & { currentTarget: HTMLFormElement }) {
		event.preventDefault();
		if (save.pending) return;
		const form = event.currentTarget;
		const id = transaction.id;
		const target = back;
		save.reset();
		const parsed = await ReviewSchema['~standard'].validate({ rating, comment });
		if (parsed.issues) {
			errors = toFieldErrors(parsed.issues);
		} else {
			errors = {};
			const result = await save.submit(id, parsed.value);
			if (result?.ok) {
				if (
					page.route.id === '/(app)/transactions/[transactionId]/review' &&
					page.params.transactionId === id
				)
					await goto(target);
				return;
			}
			if (result) errors = result.error.fieldErrors ?? {};
		}
		await tick();
		form.querySelector<HTMLElement>('[data-rating-error], [aria-invalid="true"]')?.focus();
	}
</script>

<PageHeader
	title={'Review ' + other.displayName}
	description={transaction.listing.title}
	back={{ href: back, label: 'Back to transaction' }}
/>
<form class="market-surface space-y-5 border p-5" onsubmit={submit} novalidate>
	{#if save.error}<FormAlert>{save.error.message}</FormAlert>{/if}
	<fieldset class="space-y-2">
		<legend class="text-sm font-semibold">Rating</legend>
		<div class="flex flex-wrap gap-2">
			{#each [1, 2, 3, 4, 5] as stars (stars)}
				<label
					class="cursor-pointer rounded-md p-2 text-xl has-focus-visible:ring-2 has-focus-visible:ring-ring"
				>
					<input
						class="sr-only"
						type="radio"
						name={formId + '-rating'}
						value={stars}
						bind:group={rating}
						aria-label={stars + (stars === 1 ? ' star' : ' stars')}
						data-rating-error={errors.rating && stars === 1 ? '' : undefined}
						aria-describedby={errors.rating ? formId + '-rating-error' : undefined}
					/>
					<span
						class={stars <= rating ? 'text-primary' : 'text-muted-foreground'}
						aria-hidden="true">{stars <= rating ? '★' : '☆'}</span
					>
				</label>
			{/each}
		</div>
		{#if errors.rating}<p id={formId + '-rating-error'} class="text-sm text-destructive">
				{errors.rating}
			</p>{/if}
	</fieldset>
	<FormField
		id={formId + '-comment'}
		label="Comment"
		optional
		error={errors.comment}
		description={'Up to ' + REVIEW_COMMENT_MAX + ' characters.'}
	>
		{#snippet children({ id, describedBy, invalid })}
			<Textarea
				{id}
				bind:value={comment}
				maxlength={REVIEW_COMMENT_MAX}
				aria-invalid={invalid}
				aria-describedby={describedBy}
			/>
		{/snippet}
	</FormField>
	<Button type="submit" disabled={save.pending}>{save.pending ? 'Posting…' : 'Post review'}</Button>
</form>
