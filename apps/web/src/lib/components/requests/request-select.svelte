<script lang="ts">
	import FormField from '#lib/components/app/form-field.svelte';

	let {
		name,
		label,
		options,
		value = '',
		empty,
		filter = false,
		error,
		optional = false
	}: {
		name: string;
		label: string;
		options: Readonly<Record<string, string>>;
		value?: string;
		empty?: string;
		filter?: boolean;
		error?: string;
		optional?: boolean;
	} = $props();
</script>

<FormField id="request-{name}" {label} {error} {optional} hideLabel={filter}>
	{#snippet children({ id, describedBy, invalid })}
		<select
			{id}
			{name}
			{value}
			aria-describedby={describedBy}
			aria-invalid={invalid || undefined}
			class={filter
				? "choice-chip market-filter-chip w-full min-w-0 appearance-none bg-[url('/design/caret.svg')] bg-[right_0.75rem_center] bg-no-repeat pr-9 text-left focus-visible:border-ring aria-invalid:border-destructive"
				: 'h-12 w-full min-w-0 rounded-lg border border-field-border bg-background px-3 text-foreground focus-visible:border-ring aria-invalid:border-destructive'}
		>
			{#if empty}<option value="">{empty}</option>{/if}
			{#each Object.entries(options) as [key, label] (key)}
				<option value={key}>{label}</option>
			{/each}
		</select>
	{/snippet}
</FormField>
