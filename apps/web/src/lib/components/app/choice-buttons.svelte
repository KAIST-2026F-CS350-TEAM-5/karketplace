<script lang="ts">
	let {
		name,
		label,
		options,
		value = $bindable(''),
		error,
		emptyLabel
	}: {
		name: string;
		label: string;
		options: Record<string, string>;
		value?: string;
		error?: string;
		emptyLabel?: string;
	} = $props();
	const choices = $derived(
		emptyLabel ? [['', emptyLabel], ...Object.entries(options)] : Object.entries(options)
	);
	const errorId = $derived(name + '-choice-error');
</script>

<fieldset class="min-w-0 space-y-2" aria-describedby={error ? errorId : undefined}>
	<legend class="mb-2 text-sm font-medium">{label}</legend>
	<div class="market-filter-bar">
		{#each choices as [option, text] (option)}
			<label class="choice-chip cursor-pointer">
				<input
					class="sr-only"
					type="radio"
					{name}
					value={option}
					bind:group={value}
					aria-describedby={error ? errorId : undefined}
					data-choice-invalid={!!error}
				/>
				{text}
			</label>
		{/each}
	</div>
	{#if error}<p id={errorId} class="text-sm text-destructive">{error}</p>{/if}
</fieldset>
