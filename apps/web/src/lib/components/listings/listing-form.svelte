<script lang="ts">
	import { onDestroy, tick, untrack } from 'svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import type { ResolvedPathname } from '$app/types';
	import {
		LISTING_DESCRIPTION_MAX,
		LISTING_TITLE_MAX,
		type GatewayError,
		type Listing,
		type ListingImageRef,
		type ListingInput,
		type ListingSearch,
		type Result
	} from '@karketplace/contracts';
	import { createAction } from '#lib/client/action.svelte.ts';
	import { readListingFields, type EditorPhoto } from '#lib/client/listing-editor.ts';
	import { withListingSearch } from '#lib/client/listing-search.ts';
	import FormAlert from '#lib/components/app/form-alert.svelte';
	import FormField from '#lib/components/app/form-field.svelte';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { Input } from '#lib/components/ui/input/index.ts';
	import { Textarea } from '#lib/components/ui/textarea/index.ts';
	import { useGateway } from '#lib/gateway/context.ts';
	import { CATEGORY_LABELS, CONDITION_LABELS, EXCHANGE_TYPE_LABELS } from './listing-display.ts';
	import ListingPhotoPicker from './listing-photo-picker.svelte';
	import ChoiceButtons from '#lib/components/app/choice-buttons.svelte';

	let {
		listing,
		search,
		cancelHref,
		disabled = false,
		loadLatest
	}: {
		listing?: Listing;
		search: ListingSearch;
		cancelHref: ResolvedPathname;
		disabled?: boolean;
		loadLatest?: () => Promise<GatewayError | null>;
	} = $props();

	const gateway = useGateway();
	// The version and fields belong to the same initial snapshot until the editor is reset.
	const initial = untrack(() => listing);
	const save = createAction(gateway, (data: ListingInput) =>
		initial ? gateway.updateListing(initial.id, data, initial.version) : gateway.createListing(data)
	);
	const lifetime = new AbortController();
	onDestroy(() => lifetime.abort());

	let photos = $state<EditorPhoto[]>(
		initial?.images.map(({ id, alt }) => ({ key: id, id, alt })) ?? []
	);
	let exchangeType = $state<string>(initial?.exchangeType ?? 'SALE');
	let price = $state(initial?.price?.toString() ?? '');
	let pending = $state(false);
	let reloading = $state(false);
	let uploading = $state<string>();
	let failure = $state.raw<GatewayError | null>(null);
	let reloadError = $state<GatewayError | null>(null);
	const errors = $derived(failure?.fieldErrors ?? {});

	async function attachPhotos(): Promise<Result<ListingImageRef[]>> {
		const images: ListingImageRef[] = [];
		for (const [index, photo] of photos.entries()) {
			const alt = photo.alt.trim();
			if (!photo.file) {
				images.push({ id: photo.id, alt });
				continue;
			}
			uploading = photo.key;
			const result = await gateway.uploadListingImage(photo.file, lifetime.signal);
			if (lifetime.signal.aborted)
				return { ok: false, error: { code: 'CONFLICT', message: 'The editor was closed.' } };
			if (!result.ok) {
				photos[index] = { ...photo, error: result.error.message };
				return {
					ok: false,
					error: {
						...result.error,
						message:
							'Photo ' +
							(index + 1) +
							' could not be uploaded. Try saving again or remove that photo.'
					}
				};
			}
			const { id } = result.data;
			URL.revokeObjectURL(photo.preview);
			photos[index] = { key: photo.key, id, alt };
			images.push({ id, alt });
		}
		uploading = undefined;
		return { ok: true, data: images };
	}

	async function focusError(form: HTMLFormElement) {
		await tick();
		if (lifetime.signal.aborted) return;
		const target =
			form.querySelector<HTMLElement>(
				'.market-editor-fields :is([aria-invalid="true"], [data-choice-invalid="true"])'
			) ??
			form.querySelector<HTMLElement>('[aria-invalid="true"]') ??
			form.querySelector<HTMLElement>('[data-listing-error]');
		target?.focus();
	}

	async function submit(event: SubmitEvent & { currentTarget: HTMLFormElement }) {
		event.preventDefault();
		if (pending || reloading || disabled) return;
		const form = event.currentTarget;
		reloadError = null;
		const fields = readListingFields(new FormData(form), photos.length);
		if (!fields.ok) {
			failure = fields.error;
			await focusError(form);
			return;
		}
		pending = true;
		failure = null;
		try {
			const images = await attachPhotos();
			if (lifetime.signal.aborted) return;
			if (!images.ok) {
				failure = images.error;
			} else {
				const result = await save.submit({ ...fields.data, images: images.data });
				if (lifetime.signal.aborted || !result) return;
				if (result.ok) {
					await goto(
						withListingSearch(
							resolve('/(app)/listings/[itemId]', {
								itemId: result.data.id
							}),
							search
						),
						{ replace: true }
					);
				} else {
					failure = result.error;
				}
			}
		} finally {
			pending = false;
			uploading = undefined;
		}
		if (failure) await focusError(form);
	}

	async function reload() {
		if (!loadLatest || pending || reloading) return;
		reloading = true;
		try {
			const error = await loadLatest();
			if (!lifetime.signal.aborted) reloadError = error;
		} finally {
			reloading = false;
		}
	}
</script>

<form
	method="post"
	novalidate
	onsubmit={submit}
	aria-busy={pending || reloading}
	class="mx-auto max-w-5xl space-y-4"
>
	{#if failure}
		<div data-listing-error tabindex="-1">
			<FormAlert>
				<p>{failure.message}</p>
				{#if failure.code === 'CONFLICT' && loadLatest}
					<p>Loading the latest version replaces the fields and photos in this editor.</p>
					<Button type="button" variant="outline" disabled={pending || reloading} onclick={reload}>
						{reloading ? 'Loading…' : 'Load latest version'}
					</Button>
				{/if}
			</FormAlert>
		</div>
	{/if}
	{#if reloadError}<FormAlert>{reloadError.message}</FormAlert>{/if}
	<fieldset
		disabled={pending || reloading || disabled}
		class="market-editor market-editor--with-photos"
	>
		<div class="market-editor-photo">
			<ListingPhotoPicker bind:photos error={errors.images} {uploading} />
		</div>
		<div class="market-editor-fields">
			<FormField id="listing-title" label="Title" error={errors.title}>
				{#snippet children({ id, describedBy, invalid })}
					<Input
						{id}
						name="title"
						placeholder="Title here"
						value={initial?.title ?? ''}
						maxlength={LISTING_TITLE_MAX}
						required
						aria-describedby={describedBy}
						aria-invalid={invalid}
					/>
				{/snippet}
			</FormField>
			<FormField id="listing-description" label="Description" error={errors.description}>
				{#snippet children({ id, describedBy, invalid })}
					<Textarea
						{id}
						name="description"
						placeholder="Explain your item"
						value={initial?.description ?? ''}
						maxlength={LISTING_DESCRIPTION_MAX}
						required
						aria-describedby={describedBy}
						aria-invalid={invalid}
					/>
				{/snippet}
			</FormField>
			<ChoiceButtons
				name="category"
				label="Category"
				options={CATEGORY_LABELS}
				value={initial?.category ?? ''}
				error={errors.category}
			/>
			<ChoiceButtons
				name="condition"
				label="Condition"
				options={CONDITION_LABELS}
				value={initial?.condition ?? ''}
				error={errors.condition}
			/>
			<ChoiceButtons
				name="exchangeType"
				label="Exchange type"
				options={EXCHANGE_TYPE_LABELS}
				bind:value={exchangeType}
				error={errors.exchangeType}
			/>
			{#if exchangeType === 'SALE'}
				<FormField id="listing-price" label="Price (₩)" error={errors.price}>
					{#snippet children({ id, describedBy, invalid })}
						<Input
							{id}
							name="price"
							bind:value={price}
							inputmode="numeric"
							required
							aria-describedby={describedBy}
							aria-invalid={invalid}
						/>
					{/snippet}
				</FormField>
			{/if}
		</div>
	</fieldset>

	<div class="market-editor-actions">
		<Button href={cancelHref} variant="ghost" disabled={pending || reloading}>Cancel</Button>
		<Button type="submit" disabled={pending || reloading || disabled}>
			{uploading
				? 'Uploading photos…'
				: pending
					? 'Saving…'
					: initial
						? 'Save changes'
						: 'Publish listing'}
		</Button>
	</div>
</form>
