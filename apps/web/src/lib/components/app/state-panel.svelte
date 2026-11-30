<script lang="ts">
	import type { ComponentProps, Snippet } from 'svelte';
	import Icon from './icon.svelte';
	import { cn } from '#lib/utils.ts';

	type Props = {
		icon: ComponentProps<typeof Icon>['icon'];
		title: string;
		description?: string;
		children?: Snippet;
		class?: string;
		role?: 'status' | 'alert';
	};
	let { icon, title, description, children, class: className, role = 'status' }: Props = $props();
</script>

<div
	class={cn(
		'flex flex-col items-center justify-center gap-3 rounded-xl bg-[#FFFFFF] px-6 py-12 text-center',
		className
	)}
	{role}
>
	<Icon {icon} class="size-6 text-muted-foreground" />
	<div class="max-w-sm space-y-1">
		<h2 class="text-base font-semibold">{title}</h2>
		{#if description}
			<p class="text-sm text-muted-foreground">{description}</p>
		{/if}
	</div>
	{#if children}
		<div class="mt-1 flex flex-wrap items-center justify-center gap-2">{@render children()}</div>
	{/if}
</div>
