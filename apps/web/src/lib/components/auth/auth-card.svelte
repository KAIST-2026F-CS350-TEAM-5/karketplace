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

<section class="rounded-2xl bg-card p-6 sm:p-8">
	<PageHeader {title} {description} />
	{@render children()}
</section>
{#if footer}
	<div class="mt-5 text-center text-sm text-muted-foreground">
		{@render footer()}
	</div>
{/if}
