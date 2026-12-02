<script lang="ts">
	import type { HTMLInputAttributes } from 'svelte/elements';
	import FormField from '#lib/components/app/form-field.svelte';
	import { Input } from '#lib/components/ui/input/index.ts';

	let {
		name,
		label,
		error,
		description,
		hideLabel,
		...input
	}: {
		name: string;
		label: string;
		error?: string;
		description?: string;
		hideLabel?: boolean;
		placeholder?: string;
		class?: string;
		type?: 'text' | 'email' | 'password';
		value?: string;
		readonly?: boolean;
		autocomplete?: HTMLInputAttributes['autocomplete'];
		inputmode?: HTMLInputAttributes['inputmode'];
		maxlength?: number;
	} = $props();
</script>

<FormField id={name} {label} {error} {description} {hideLabel}>
	{#snippet children({ id, describedBy, invalid })}
		<Input {id} {name} {...input} required aria-invalid={invalid} aria-describedby={describedBy} />
	{/snippet}
</FormField>
