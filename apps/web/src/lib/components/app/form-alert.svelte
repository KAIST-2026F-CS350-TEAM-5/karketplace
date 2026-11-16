<script lang="ts">
	import { AlertIcon, CheckCircleIcon, InfoIcon } from '#lib/icons.ts';
	import type { Snippet } from 'svelte';
	import Icon from './icon.svelte';
	import { cn } from '#lib/utils.ts';

	type Props = {
		tone?: 'error' | 'success' | 'info';
		title?: string;
		children?: Snippet;
		class?: string;
	};
	let { tone = 'error', title, children, class: className }: Props = $props();

	const icon = $derived(
		tone === 'error' ? AlertIcon : tone === 'success' ? CheckCircleIcon : InfoIcon
	);
</script>

<div
	role={tone === 'error' ? 'alert' : 'status'}
	class={cn(
		'flex gap-3 rounded-lg p-3 text-sm',
		tone === 'error' && 'bg-destructive/5 text-destructive',
		tone === 'success' && 'bg-secondary text-foreground',
		tone === 'info' && 'bg-muted/60 text-foreground',
		className
	)}
>
	<Icon {icon} class="mt-0.5 size-4 shrink-0" />
	<div class="space-y-1">
		{#if title}<p class="font-medium">{title}</p>{/if}
		{#if children}<div class={tone === 'info' ? 'text-muted-foreground' : ''}>
				{@render children()}
			</div>{/if}
	</div>
</div>
