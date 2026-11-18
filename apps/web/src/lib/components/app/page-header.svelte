<script lang="ts">
	import type { ResolvedPathname } from '$app/types';
	import { ChevronLeftIcon } from '#lib/icons.ts';
	import type { Snippet } from 'svelte';
	import Icon from './icon.svelte';

	type Props = {
		title: string;
		description?: string;
		/** `href` must already be built with `resolve()`. */
		back?: { href: ResolvedPathname; label: string };
		actions?: Snippet;
		meta?: Snippet;
	};
	let { title, description, back, actions, meta }: Props = $props();
</script>

<header class="mb-6 space-y-3">
	{#if back}
		<a
			href={back.href}
			class="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
		>
			<Icon icon={ChevronLeftIcon} class="size-4" />
			{back.label}
		</a>
	{/if}
	<div class="flex flex-wrap items-end justify-between gap-4">
		<div class="min-w-0 space-y-1">
			<h1 class="text-2xl font-semibold wrap-anywhere sm:text-3xl">{title}</h1>
			{#if description}
				<p class="max-w-2xl text-sm text-muted-foreground">{description}</p>
			{/if}
			{#if meta}<div class="pt-1">{@render meta()}</div>{/if}
		</div>
		{#if actions}
			<div class="flex flex-wrap items-center gap-2">{@render actions()}</div>
		{/if}
	</div>
</header>
