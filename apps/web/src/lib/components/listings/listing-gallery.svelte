<script lang="ts">
	import type { ListingImage } from '@karketplace/contracts';
	import ListingPhoto from './listing-photo.svelte';

	let { images, title }: { images: ListingImage[]; title: string } = $props();
	let selectedId = $state<string>();
	const active = $derived(images.find((image) => image.id === selectedId) ?? images[0]);
</script>

<div class="min-w-0 space-y-3">
	<ListingPhoto
		image={active}
		alt={active?.alt.trim() || title}
		class="aspect-square max-h-[34rem]"
		eager
	/>
	{#if images.length > 1}
		<ul class="flex gap-2 overflow-x-auto px-5 pt-1 pb-2" aria-label="Listing photos">
			{#each images as image, i (image.id)}
				<li class="shrink-0">
					<button
						type="button"
						class="block size-16 rounded-lg opacity-70 hover:opacity-100 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none aria-pressed:opacity-100 aria-pressed:ring-2 aria-pressed:ring-ring"
						aria-label="Show photo {i + 1} of {images.length}"
						aria-pressed={image.id === active?.id}
						onclick={() => (selectedId = image.id)}
					>
						<ListingPhoto {image} class="size-full rounded-lg" />
					</button>
				</li>
			{/each}
		</ul>
	{/if}
</div>
