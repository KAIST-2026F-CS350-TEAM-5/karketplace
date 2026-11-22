<script lang="ts">
	import { tick } from 'svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { MAX_PRICE_KRW, SEARCH_QUERY_MAX, type ListingSearch } from '@karketplace/contracts';
	import { parseListingSearch, withListingSearch } from '#lib/client/listing-search.ts';
	import DesignIcon from '#lib/components/app/design-icon.svelte';
	import FormField from '#lib/components/app/form-field.svelte';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { Input } from '#lib/components/ui/input/index.ts';
	import {
		CATEGORY_LABELS,
		CONDITION_LABELS,
		EXCHANGE_TYPE_LABELS,
		SORT_LABELS
	} from './listing-display.ts';
	import ListingSelect from './listing-select.svelte';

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
	class="space-y-3"
	role="search"
	aria-label="Search listings"
>
	<FormField id="listing-q" label="Keyword" hideLabel>
		{#snippet children({ id })}
			<Input
				{id}
				name="q"
				type="search"
				value={applied.q ?? ''}
				maxlength={SEARCH_QUERY_MAX}
				placeholder="Search by title or description"
				class="h-12 rounded-full border-field-border bg-background px-4"
			/>
		{/snippet}
	</FormField>
	<div class="market-filter-bar">
		<ListingSelect
			filter
			name="category"
			label="Category"
			options={CATEGORY_LABELS}
			value={applied.category ?? ''}
			emptyLabel="All categories"
		/>
		<ListingSelect
			filter
			name="condition"
			label="Condition"
			options={CONDITION_LABELS}
			value={applied.condition ?? ''}
			emptyLabel="Any condition"
		/>
		<ListingSelect
			filter
			name="exchangeType"
			label="Exchange type"
			options={EXCHANGE_TYPE_LABELS}
			value={applied.exchangeType ?? ''}
			emptyLabel="Any type"
		/>
		<ListingSelect
			filter
			name="sort"
			label="Sort by"
			options={SORT_LABELS}
			value={applied.sort ?? 'newest'}
		/>
	</div>
	<div class="flex flex-wrap items-start justify-between gap-2">
		<details
			class="min-w-0"
			open={applied.minPrice !== undefined ||
				applied.maxPrice !== undefined ||
				!!priceErrors.minPrice ||
				!!priceErrors.maxPrice}
		>
			<summary class="flex cursor-pointer list-none items-center gap-2 rounded-full">
				<DesignIcon name="filters" />
				<span class="text-sm font-medium">Price filters</span>
			</summary>
			<div class="mt-3 grid grid-cols-2 gap-2">
				{@render priceField('minPrice', 'Minimum price (₩)', applied.minPrice)}
				{@render priceField('maxPrice', 'Maximum price (₩)', applied.maxPrice)}
			</div>
		</details>
		<div class="flex flex-wrap items-center gap-2">
			<button type="submit" aria-label="Search" class="shrink-0 rounded-full"
				><DesignIcon name="search" /></button
			>
			{#if Object.values(applied).some((value) => value !== undefined)}
				<Button href={resolve('/(app)/listings')} variant="ghost">Reset filters</Button>
			{/if}
		</div>
	</div>
</form>
