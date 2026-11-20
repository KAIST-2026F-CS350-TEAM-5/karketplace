<script lang="ts">
	import FormField from '#lib/components/app/form-field.svelte';

	let {
		name,
		label,
		options,
		value = '',
		empty,
		error,
		optional = false
	}: {
		name: string;
		label: string;
		options: Readonly<Record<string, string>>;
		value?: string;
		empty?: string;
		error?: string;
		optional?: boolean;
	} = $props();
</script>

<FormField id="request-{name}" {label} {error} {optional}>
	{#snippet children({ id, describedBy, invalid })}
		<select
			{id}
			{name}
			{value}
			aria-describedby={describedBy}
			aria-invalid={invalid || undefined}
			class="h-9 w-full min-w-0 rounded-4xl border border-transparent bg-input px-3 text-base text-foreground outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 aria-invalid:border-destructive md:text-sm"
		>
			{#if empty}<option value="">{empty}</option>{/if}
			{#each Object.entries(options) as [key, label] (key)}
				<option value={key}>{label}</option>
			{/each}
		</select>
	{/snippet}
</FormField>
