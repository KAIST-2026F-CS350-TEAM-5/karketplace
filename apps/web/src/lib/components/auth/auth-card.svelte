<script lang="ts">
	import type { Snippet } from 'svelte';
	import PageHeader from '#lib/components/app/page-header.svelte';

	let {
		title,
		description,
		children,
		footer
	}: {
		title: string;
		description?: string;
		children: Snippet;
		footer?: Snippet;
	} = $props();
</script>

<section class="w-full">
	<PageHeader {title} {description} />
	{@render children()}
</section>
{#if footer}
	<div class="mt-5 text-center text-sm text-muted-foreground">
		{@render footer()}
	</div>
{/if}
