<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { SEARCH_QUERY_MAX, type RequestSearch, type RequestSort } from '@karketplace/contracts';
	import { parseRequestSearch } from '#lib/client/request-board.ts';
	import { withSearchParams } from '#lib/client/search-params.ts';
	import FormField from '#lib/components/app/form-field.svelte';
	import { CATEGORY_LABELS, CONDITION_LABELS } from '#lib/components/app/item-labels.ts';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { Input } from '#lib/components/ui/input/index.ts';
	import RequestSelect from './request-select.svelte';

	let { applied }: { applied: RequestSearch } = $props();
	const sorts: Record<RequestSort, string> = {
		newest: 'Newest',
		deadline: 'Nearest deadline',
		budgetDesc: 'Highest budget'
	};

	async function submit(event: SubmitEvent & { currentTarget: HTMLFormElement }) {
		event.preventDefault();
		const data = new FormData(event.currentTarget);
		const search = parseRequestSearch({
			get(name) {
				const value = data.get(name);
				return typeof value === 'string' ? value : null;
			}
		});
		await goto(withSearchParams(resolve('/(app)/requests'), search));
	}
</script>

<form
	method="get"
	action={resolve('/(app)/requests')}
	onsubmit={submit}
	class="space-y-3"
	role="search"
	aria-label="Search requests"
>
	<FormField id="request-keyword" label="Keyword" hideLabel>
		{#snippet children({ id })}
			<Input
				{id}
				name="q"
				type="search"
				value={applied.q ?? ''}
				maxlength={SEARCH_QUERY_MAX}
				placeholder="Search by title or description"
				class="h-12 rounded-full border-0 bg-background px-4"
			/>
		{/snippet}
	</FormField>
	<div class="market-filter-bar">
		<RequestSelect
			filter
			name="category"
			label="Category"
			options={CATEGORY_LABELS}
			value={applied.category}
			empty="All categories"
		/>
		<RequestSelect
			filter
			name="desiredCondition"
			label="Condition"
			options={CONDITION_LABELS}
			value={applied.desiredCondition}
			empty="Any condition"
		/>
		<RequestSelect
			filter
			name="sort"
			label="Sort by"
			options={sorts}
			value={applied.sort ?? 'newest'}
		/>
		<div class="flex flex-wrap items-center gap-2 self-end">
			<Button type="submit" variant="secondary" class="rounded-full">Search</Button>
			{#if Object.values(applied).some((value) => value !== undefined)}
				<Button href={resolve('/(app)/requests')} variant="ghost">Reset filters</Button>
			{/if}
		</div>
	</div>
</form>
