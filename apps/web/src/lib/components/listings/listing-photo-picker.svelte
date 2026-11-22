<script lang="ts">
	import { onDestroy } from 'svelte';
	import {
		ACCEPTED_IMAGE_TYPES,
		IMAGE_ALT_MAX,
		MAX_IMAGE_BYTES,
		MAX_LISTING_IMAGES,
		MIN_LISTING_IMAGES
	} from '@karketplace/contracts';
	import type { EditorPhoto } from '#lib/client/listing-editor.ts';
	import FormAlert from '#lib/components/app/form-alert.svelte';
	import DesignIcon from '#lib/components/app/design-icon.svelte';
	import FormField from '#lib/components/app/form-field.svelte';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { Input } from '#lib/components/ui/input/index.ts';
	import ListingPhoto from './listing-photo.svelte';

	let {
		photos = $bindable(),
		error,
		uploading
	}: {
		photos: EditorPhoto[];
		error?: string;
		uploading?: string;
	} = $props();
	let selectionErrors = $state<string[]>([]);
	let sequence = 0;
	const maxMegabytes = MAX_IMAGE_BYTES / 1024 ** 2;

	onDestroy(() => {
		for (const photo of photos) {
			if (photo.preview) URL.revokeObjectURL(photo.preview);
		}
	});

	function select(event: Event & { currentTarget: HTMLInputElement }) {
		const input = event.currentTarget;
		const problems: string[] = [];
		const selected: EditorPhoto[] = [];
		for (const file of input.files ?? []) {
			if (!ACCEPTED_IMAGE_TYPES.some((type) => type === file.type)) {
				problems.push(file.name + ' must be a JPEG, PNG or WebP image.');
			} else if (!file.size || file.size > MAX_IMAGE_BYTES) {
				problems.push(file.name + ' must be a nonempty image up to ' + maxMegabytes + ' MB.');
			} else if (photos.length + selected.length === MAX_LISTING_IMAGES) {
				problems.push('A listing can have up to ' + MAX_LISTING_IMAGES + ' photos.');
				break;
			} else {
				selected.push({
					key: 'selected-' + ++sequence,
					alt: '',
					file,
					preview: URL.createObjectURL(file)
				});
			}
		}
		photos = [...photos, ...selected];
		selectionErrors = problems;
		input.value = '';
	}

	function remove(index: number) {
		const photo = photos[index];
		if (photo.preview) URL.revokeObjectURL(photo.preview);
		photos = photos.filter((_, position) => position !== index);
		selectionErrors = [];
	}

	function move(index: number, direction: -1 | 1) {
		const target = index + direction;
		const reordered = [...photos];
		[reordered[target], reordered[index]] = [reordered[index], reordered[target]];
		photos = reordered;
	}
</script>

<div class="space-y-4">
	<h2 class="text-xl font-semibold">Photos</h2>
	<FormField
		id="listing-photos"
		label="Photos"
		hideLabel
		{error}
		description="Add {MIN_LISTING_IMAGES}–{MAX_LISTING_IMAGES} JPEG, PNG or WebP files up to {maxMegabytes} MB each. The first photo appears on the listing card."
	>
		{#snippet children({ id, describedBy, invalid })}
			<div class="relative w-fit rounded-xl focus-within:ring-2 focus-within:ring-ring">
				<label
					for={id}
					class="flex size-27 cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border border-field-border bg-background"
					aria-hidden="true"
				>
					<DesignIcon name="add" />
					<span class="text-sm text-muted-foreground">{photos.length}/{MAX_LISTING_IMAGES}</span>
				</label>
				<Input
					{id}
					type="file"
					accept={ACCEPTED_IMAGE_TYPES.join(',')}
					multiple
					onchange={select}
					aria-describedby={describedBy}
					aria-invalid={invalid}
					class="sr-only top-0 left-0"
				/>
			</div>
		{/snippet}
	</FormField>
	{#if selectionErrors.length}
		<FormAlert>
			<ul class="space-y-1">
				{#each selectionErrors as problem, index (index)}<li class="wrap-anywhere">
						{problem}
					</li>{/each}
			</ul>
		</FormAlert>
	{/if}
	{#if photos.length}
		<ol aria-label="Listing photos in display order" class="space-y-3">
			{#each photos as photo, index (photo.key)}
				<li
					class="grid min-w-0 grid-cols-[3.5rem_minmax(0,1fr)] items-start gap-3 rounded-xl bg-background p-3 sm:grid-cols-[5rem_minmax(0,1fr)]"
				>
					{#if photo.file}
						<img src={photo.preview} alt="" class="aspect-square w-full rounded-lg object-cover" />
					{:else}
						<ListingPhoto image={photo} class="aspect-square rounded-lg" />
					{/if}
					<div class="min-w-0 space-y-2">
						<FormField
							id="listing-photo-{photo.key}"
							label="Photo {index + 1} description"
							optional
						>
							{#snippet children({ id })}
								<Input {id} bind:value={photo.alt} maxlength={IMAGE_ALT_MAX} />
							{/snippet}
						</FormField>
						{#if uploading === photo.key}
							<p class="text-xs text-muted-foreground" role="status">
								Uploading photo {index + 1}…
							</p>
						{:else if photo.error}
							<p class="text-sm wrap-anywhere text-destructive">Photo {index + 1}. {photo.error}</p>
						{/if}
						<div class="flex flex-wrap gap-1">
							<Button
								type="button"
								variant="ghost"
								size="sm"
								aria-label="Move photo {index + 1} earlier"
								disabled={index === 0}
								onclick={() => move(index, -1)}>Move earlier</Button
							>
							<Button
								type="button"
								variant="ghost"
								size="sm"
								aria-label="Move photo {index + 1} later"
								disabled={index === photos.length - 1}
								onclick={() => move(index, 1)}>Move later</Button
							>
							<Button
								type="button"
								variant="ghost"
								size="sm"
								aria-label="Remove photo {index + 1}"
								onclick={() => remove(index)}>Remove</Button
							>
						</div>
					</div>
				</li>
			{/each}
		</ol>
	{/if}
</div>
