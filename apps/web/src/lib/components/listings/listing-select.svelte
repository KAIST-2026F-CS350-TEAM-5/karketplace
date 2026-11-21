<script lang="ts">
	import type { HTMLSelectAttributes } from 'svelte/elements';
	import FormField from '#lib/components/app/form-field.svelte';

	let {
		name,
		label,
		options,
		value,
		emptyLabel,
		error,
		onchange
	}: {
		name: string;
		label: string;
		options: Readonly<Record<string, string>>;
		value: string;
		emptyLabel?: string;
		error?: string;
		onchange?: HTMLSelectAttributes['onchange'];
	} = $props();
</script>

<FormField id="listing-{name}" {label} {error}>
	{#snippet children({ id, describedBy, invalid })}
		<select
			{id}
			{name}
			{value}
			{onchange}
			aria-describedby={describedBy}
			aria-invalid={invalid || undefined}
			class="h-9 w-full min-w-0 rounded-4xl border border-transparent bg-input px-3 text-base text-foreground outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 aria-invalid:border-destructive md:text-sm"
		>
			{#if emptyLabel}<option value="">{emptyLabel}</option>{/if}
			{#each Object.entries(options) as [key, option] (key)}
				<option value={key}>{option}</option>
			{/each}
		</select>
	{/snippet}
</FormField>
