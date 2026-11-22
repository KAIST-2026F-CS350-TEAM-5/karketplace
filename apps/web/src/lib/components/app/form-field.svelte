<script lang="ts">
	import type { Snippet } from 'svelte';
	import { Label } from '#lib/components/ui/label/index.ts';

	type Props = {
		id: string;
		label: string;
		error?: string | null;
		description?: string;
		optional?: boolean;
		hideLabel?: boolean;
		/** Receives the ids to wire into the control's aria attributes. */
		children: Snippet<[{ id: string; describedBy: string | undefined; invalid: boolean }]>;
		class?: string;
	};
	let {
		id,
		label,
		error,
		description,
		optional = false,
		hideLabel = false,
		children,
		class: className
	}: Props = $props();

	const describedBy = $derived(
		[description ? `${id}-description` : null, error ? `${id}-error` : null]
			.filter(Boolean)
			.join(' ') || undefined
	);
</script>

<div class={['space-y-2', className]}>
	<Label for={id} class={hideLabel ? 'sr-only' : 'text-sm font-medium'}>
		{label}
		{#if optional}<span class="font-normal text-muted-foreground">(optional)</span>{/if}
	</Label>
	{@render children({ id, describedBy, invalid: !!error })}
	{#if description}
		<p id="{id}-description" class="text-xs text-muted-foreground">{description}</p>
	{/if}
	{#if error}
		<p id="{id}-error" class="text-sm text-destructive">{error}</p>
	{/if}
</div>
