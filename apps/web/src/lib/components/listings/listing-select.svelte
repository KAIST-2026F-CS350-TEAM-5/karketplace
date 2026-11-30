<script lang="ts">
	import type { HTMLSelectAttributes } from 'svelte/elements';
	import FormField from '#lib/components/app/form-field.svelte';

	let {
		name,
		label,
		options,
		value,
		emptyLabel,
		filter = false,
		error,
		onchange
	}: {
		name: string;
		label: string;
		options: Readonly<Record<string, string>>;
		value: string;
		emptyLabel?: string;
		filter?: boolean;
		error?: string;
		onchange?: HTMLSelectAttributes['onchange'];
	} = $props();
</script>

<FormField id="listing-{name}" {label} {error} hideLabel={filter}>
	{#snippet children({ id, describedBy, invalid })}
		<select
			{id}
			{name}
			{value}
			{onchange}
			aria-describedby={describedBy}
			aria-invalid={invalid || undefined}
			class={filter
				? "choice-chip market-filter-chip w-full min-w-0 appearance-none bg-[url('/design/caret.svg')] bg-[right_0.75rem_center] bg-no-repeat pr-9 text-left focus-visible:border-ring aria-invalid:border-destructive"
				: 'h-12 w-full min-w-0 rounded-lg border border-field-border bg-background px-3 text-foreground focus-visible:border-ring aria-invalid:border-destructive'}
		>
			{#if emptyLabel}<option value="">{emptyLabel}</option>{/if}
			{#each Object.entries(options) as [key, option] (key)}
				<option value={key}>{option}</option>
			{/each}
		</select>
	{/snippet}
</FormField>
