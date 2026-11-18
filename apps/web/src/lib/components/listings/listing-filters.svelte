<script lang="ts">
	import { tick } from 'svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { MAX_PRICE_KRW, SEARCH_QUERY_MAX, type ListingSearch } from '@karketplace/contracts';
	import { parseListingSearch, withListingSearch } from '#lib/client/listing-search.ts';
	import FormField from '#lib/components/app/form-field.svelte';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { Input } from '#lib/components/ui/input/index.ts';
	import {
		CATEGORY_LABELS,
		CONDITION_LABELS,
		EXCHANGE_TYPE_LABELS,
		SORT_LABELS
	} from './listing-display.ts';

	let { applied }: { applied: ListingSearch } = $props();
	let priceErrors = $state<{ minPrice?: string; maxPrice?: string }>({});
	const priceLimit =
		'Enter a whole number from ₩0 to ₩' + MAX_PRICE_KRW.toLocaleString('en-KR') + '.';

	async function submit(event: SubmitEvent & { currentTarget: HTMLFormElement }) {
		event.preventDefault();
		const form = event.currentTarget;
		const data = new FormData(form);
		const get = (name: string) => {
			const value = data.get(name);
			return typeof value === 'string' ? value : null;
		};
		const next = parseListingSearch({ get });
		const { minPrice, maxPrice } = next;
		const minError = get('minPrice')?.trim() && minPrice === undefined ? priceLimit : undefined;
		let maxError = get('maxPrice')?.trim() && maxPrice === undefined ? priceLimit : undefined;
		if (minPrice !== undefined && maxPrice !== undefined && minPrice > maxPrice) {
			maxError = 'Maximum price must be at least the minimum price.';
		}
		priceErrors = { minPrice: minError, maxPrice: maxError };
		if (minError || maxError) {
			await tick();
			form.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
			return;
		}
		await goto(withListingSearch(resolve('/(app)/listings'), next));
	}
</script>

{#snippet selectField(
	name: string,
	label: string,
	options: Record<string, string>,
	value: string,
	emptyLabel?: string
)}
	<FormField id="listing-{name}" {label}>
		{#snippet children({ id })}
			<select
				{id}
				{name}
				{value}
				class="h-9 w-full min-w-0 rounded-4xl border border-transparent bg-input px-3 text-base text-foreground outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 md:text-sm"
			>
				{#if emptyLabel}<option value="">{emptyLabel}</option>{/if}
				{#each Object.entries(options) as [key, option] (key)}
					<option value={key}>{option}</option>
				{/each}
			</select>
		{/snippet}
	</FormField>
{/snippet}

{#snippet priceField(name: 'minPrice' | 'maxPrice', label: string, value: number | undefined)}
	<FormField id="listing-{name}" {label} error={priceErrors[name]}>
		{#snippet children({ id, describedBy, invalid })}
			<Input
				{id}
				{name}
				value={value?.toString() ?? ''}
				inputmode="numeric"
				aria-describedby={describedBy}
				aria-invalid={invalid}
			/>
		{/snippet}
	</FormField>
{/snippet}

<form
	method="get"
	action={resolve('/(app)/listings')}
	onsubmit={submit}
	class="space-y-4 rounded-xl bg-card p-4 sm:p-5"
	role="search"
	aria-label="Search listings"
>
	<FormField id="listing-q" label="Keyword">
		{#snippet children({ id })}
			<Input
				{id}
				name="q"
				type="search"
				value={applied.q ?? ''}
				maxlength={SEARCH_QUERY_MAX}
				placeholder="Search by title or description"
			/>
		{/snippet}
	</FormField>
	<div class="grid grid-cols-2 gap-3 md:grid-cols-4">
		{@render selectField(
			'category',
			'Category',
			CATEGORY_LABELS,
			applied.category ?? '',
			'All categories'
		)}
		{@render selectField(
			'condition',
			'Condition',
			CONDITION_LABELS,
			applied.condition ?? '',
			'Any condition'
		)}
		{@render selectField(
			'exchangeType',
			'Exchange type',
			EXCHANGE_TYPE_LABELS,
			applied.exchangeType ?? '',
			'Any type'
		)}
		{@render selectField('sort', 'Sort by', SORT_LABELS, applied.sort ?? 'newest')}
	</div>
	<div class="grid grid-cols-2 gap-3 md:grid-cols-4">
		{@render priceField('minPrice', 'Minimum price (₩)', applied.minPrice)}
		{@render priceField('maxPrice', 'Maximum price (₩)', applied.maxPrice)}
		<div class="col-span-2 flex flex-wrap items-center gap-2 md:self-end">
			<Button type="submit">Search</Button>
			{#if Object.values(applied).some((value) => value !== undefined)}
				<Button href={resolve('/(app)/listings')} variant="ghost">Reset filters</Button>
			{/if}
		</div>
	</div>
</form>
