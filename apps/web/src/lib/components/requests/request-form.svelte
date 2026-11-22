<script lang="ts">
	import { onDestroy, tick, untrack } from 'svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import type { ResolvedPathname } from '$app/types';
	import {
		REQUEST_DESCRIPTION_MAX,
		REQUEST_TITLE_MAX,
		serviceToday,
		type GatewayError,
		type ItemRequest,
		type RequestInput,
		type RequestSearch
	} from '@karketplace/contracts';
	import { createAction } from '#lib/client/action.svelte.ts';
	import { readRequestFields } from '#lib/client/request-board.ts';
	import { withSearchParams } from '#lib/client/search-params.ts';
	import FormAlert from '#lib/components/app/form-alert.svelte';
	import FormField from '#lib/components/app/form-field.svelte';
	import { CATEGORY_LABELS, CONDITION_LABELS } from '#lib/components/app/item-labels.ts';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { Input } from '#lib/components/ui/input/index.ts';
	import { Textarea } from '#lib/components/ui/textarea/index.ts';
	import { useGateway } from '#lib/gateway/context.ts';
	import ChoiceButtons from '#lib/components/app/choice-buttons.svelte';

	let {
		item,
		search,
		cancelHref,
		disabled = false
	}: {
		item?: ItemRequest;
		search: RequestSearch;
		cancelHref: ResolvedPathname;
		disabled?: boolean;
	} = $props();
	const gateway = useGateway();
	const initial = untrack(() => item);
	const save = createAction(gateway, (input: RequestInput) =>
		initial ? gateway.updateRequest(initial.id, input) : gateway.createRequest(input)
	);
	let failure = $state.raw<GatewayError | null>(null);
	let submitting = $state(false);
	let disposed = false;
	const errors = $derived(failure?.fieldErrors ?? {});
	onDestroy(() => {
		disposed = true;
	});

	async function submit(event: SubmitEvent & { currentTarget: HTMLFormElement }) {
		event.preventDefault();
		if (submitting || disabled) return;
		const form = event.currentTarget;
		const input = readRequestFields(new FormData(form));
		if (!input.ok) failure = input.error;
		else {
			failure = null;
			submitting = true;
			try {
				const result = await save.submit(input.data);
				if (disposed || !result) return;
				if (result.ok) {
					const path = resolve('/(app)/requests/[requestId]', { requestId: result.data.id });
					await goto(withSearchParams(path, search), { replace: true });
					return;
				}
				failure = result.error;
			} finally {
				submitting = false;
			}
		}
		await tick();
		const target =
			form.querySelector<HTMLElement>('[aria-invalid="true"], [data-choice-invalid="true"]') ??
			form.querySelector<HTMLElement>('[data-request-error]');
		target?.focus();
	}
</script>

<form
	method="post"
	onsubmit={submit}
	novalidate
	aria-busy={submitting}
	class="mx-auto max-w-3xl space-y-4"
>
	{#if failure}
		<div data-request-error tabindex="-1"><FormAlert>{failure.message}</FormAlert></div>
	{/if}
	<fieldset disabled={submitting || disabled} class="market-editor-fields">
		<FormField id="request-title" label="Title" error={errors.title} optional>
			{#snippet children({ id, describedBy, invalid })}
				<Input
					{id}
					name="title"
					value={initial?.title ?? ''}
					maxlength={REQUEST_TITLE_MAX}
					aria-describedby={describedBy}
					aria-invalid={invalid}
				/>
			{/snippet}
		</FormField>
		<FormField id="request-description" label="Description" error={errors.description}>
			{#snippet children({ id, describedBy, invalid })}
				<Textarea
					{id}
					name="description"
					value={initial?.description ?? ''}
					required
					maxlength={REQUEST_DESCRIPTION_MAX}
					aria-describedby={describedBy}
					aria-invalid={invalid}
				/>
			{/snippet}
		</FormField>
		<div class="grid gap-5">
			<ChoiceButtons
				name="category"
				label="Category"
				options={CATEGORY_LABELS}
				value={initial?.category ?? ''}
				emptyLabel="Any category"
				error={errors.category}
			/>
			<ChoiceButtons
				name="desiredCondition"
				label="Desired condition"
				options={CONDITION_LABELS}
				value={initial?.desiredCondition ?? ''}
				emptyLabel="Any condition"
				error={errors.desiredCondition}
			/>
			<FormField id="request-budget" label="Maximum budget (₩)" error={errors.maxPrice} optional>
				{#snippet children({ id, describedBy, invalid })}
					<Input
						{id}
						name="maxPrice"
						value={initial?.maxPrice?.toString() ?? ''}
						inputmode="numeric"
						aria-describedby={describedBy}
						aria-invalid={invalid}
					/>
				{/snippet}
			</FormField>
			<FormField
				id="request-deadline"
				label="Deadline"
				error={errors.deadline}
				description="The request closes after this date in Korea time."
				optional
			>
				{#snippet children({ id, describedBy, invalid })}
					<Input
						{id}
						name="deadline"
						type="date"
						min={serviceToday()}
						value={initial?.deadline ?? ''}
						aria-describedby={describedBy}
						aria-invalid={invalid}
					/>
				{/snippet}
			</FormField>
		</div>
	</fieldset>
	<div class="market-editor-actions">
		<Button href={cancelHref} variant="ghost" disabled={submitting}>Cancel</Button>
		<Button type="submit" disabled={submitting || disabled}>
			{submitting ? 'Saving…' : initial ? 'Save changes' : 'Post request'}
		</Button>
	</div>
</form>
