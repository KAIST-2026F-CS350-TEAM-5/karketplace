<script lang="ts">
	import { resolve } from '$app/paths';
	import { API_PREFIX, imagePath, type ListingImage } from '@karketplace/contracts';
	import Icon from '#lib/components/app/icon.svelte';
	import { ShoppingBagIcon } from '#lib/icons.ts';

	let {
		image,
		alt = '',
		eager = false,
		class: className
	}: {
		image: Pick<ListingImage, 'id'> | undefined;
		alt?: string;
		eager?: boolean;
		class?: string;
	} = $props();
	// Resolve the protected photograph route within the application's own public base.
	const source = $derived(
		image && resolve('/').replace(/\/$/, '') + API_PREFIX + imagePath(image.id)
	);
	let failedSource = $state<string>();
</script>

<div class={['grid overflow-hidden bg-muted', className]}>
	{#if source && failedSource !== source}
		<img
			src={source}
			{alt}
			loading={eager ? 'eager' : 'lazy'}
			decoding="async"
			onerror={() => (failedSource = source)}
			class="size-full object-cover"
		/>
	{:else}
		<div class="flex min-w-0 items-center justify-center text-muted-foreground">
			<Icon icon={ShoppingBagIcon} class="size-1/5 max-w-10" />
			{#if alt}<span class="sr-only">{image ? 'Photo unavailable' : 'No photo'}</span>{/if}
		</div>
	{/if}
</div>
