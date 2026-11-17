<script lang="ts">
	import { Skeleton } from '#lib/components/ui/skeleton/index.ts';

	/**
	 * First-load placeholders shaped like the real screens. They only show before any data exists;
	 * background refetches keep the current content on screen instead.
	 */
	type Variant =
		| 'listing-grid'
		| 'request-grid'
		| 'listing-detail'
		| 'detail'
		| 'form'
		| 'rows'
		| 'profile'
		| 'table'
		| 'tabs-rows';
	let { variant, label = 'Loading' }: { variant: Variant; label?: string } = $props();

	const range = (n: number) => Array.from({ length: n }, (_, i) => i);
</script>

{#snippet rows(count: number)}
	<div class="flex flex-col gap-1.5">
		{#each range(count) as i (i)}
			<div class="flex items-center gap-3 rounded-xl bg-card p-4">
				<Skeleton class="size-12 shrink-0 rounded-lg" />
				<div class="flex-1 space-y-2">
					<Skeleton class="h-4 w-2/5" />
					<Skeleton class="h-3 w-3/5" />
				</div>
				<Skeleton class="h-6 w-20 rounded-md" />
			</div>
		{/each}
	</div>
{/snippet}

<div role="status" aria-busy="true" data-testid="page-skeleton">
	<span class="sr-only">{label}…</span>
	{#if variant === 'listing-grid'}
		<div class="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4">
			{#each range(8) as i (i)}
				<div class="overflow-hidden rounded-xl bg-card">
					<Skeleton class="aspect-[4/3] rounded-none" />
					<div class="space-y-2 p-4">
						<Skeleton class="h-4 w-4/5" />
						<Skeleton class="h-5 w-1/3" />
						<Skeleton class="h-3 w-2/3" />
					</div>
				</div>
			{/each}
		</div>
	{:else if variant === 'request-grid'}
		<div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
			{#each range(6) as i (i)}
				<div class="space-y-3 rounded-xl bg-card p-4">
					<Skeleton class="h-4 w-3/5" />
					<Skeleton class="h-3 w-full" />
					<Skeleton class="h-3 w-4/5" />
					<div class="flex gap-1.5">
						<Skeleton class="h-5 w-20 rounded-md" />
						<Skeleton class="h-5 w-24 rounded-md" />
					</div>
				</div>
			{/each}
		</div>
	{:else if variant === 'listing-detail'}
		<Skeleton class="mb-4 h-4 w-20" />
		<div class="grid gap-8 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
			<div class="space-y-3">
				<Skeleton class="aspect-[4/3] rounded-2xl" />
				<div class="flex gap-2">
					<Skeleton class="size-16 rounded-lg" />
					<Skeleton class="size-16 rounded-lg" />
				</div>
			</div>
			<div class="space-y-5">
				<Skeleton class="h-6 w-24 rounded-md" />
				<Skeleton class="h-8 w-4/5" />
				<Skeleton class="h-7 w-1/3" />
				<Skeleton class="h-28 w-full rounded-xl" />
				<Skeleton class="h-20 w-full" />
				<Skeleton class="h-10 w-full" />
			</div>
		</div>
	{:else if variant === 'detail'}
		<div class="mb-6 space-y-3">
			<Skeleton class="h-4 w-24" />
			<Skeleton class="h-8 w-2/3 max-w-md" />
			<Skeleton class="h-4 w-1/2 max-w-sm" />
		</div>
		<div class="grid gap-6 lg:grid-cols-[minmax(0,1fr)_21rem]">
			<div class="space-y-4">
				<Skeleton class="h-36 w-full rounded-xl" />
				<Skeleton class="h-24 w-full rounded-xl" />
				<Skeleton class="h-24 w-full rounded-xl" />
			</div>
			<Skeleton class="h-72 w-full rounded-xl" />
		</div>
	{:else if variant === 'form'}
		<div class="mx-auto max-w-3xl space-y-6">
			<Skeleton class="h-8 w-48" />
			<div class="grid grid-cols-2 gap-3 sm:grid-cols-4">
				<Skeleton class="aspect-square rounded-xl" />
				<Skeleton class="aspect-square rounded-xl" />
			</div>
			{#each range(4) as i (i)}
				<div class="space-y-2">
					<Skeleton class="h-4 w-24" />
					<Skeleton class="h-9 w-full" />
				</div>
			{/each}
			<Skeleton class="h-32 w-full" />
		</div>
	{:else if variant === 'rows'}
		{@render rows(5)}
	{:else if variant === 'tabs-rows'}
		<div class="mb-6 flex gap-2">
			<Skeleton class="h-9 w-28" />
			<Skeleton class="h-9 w-28" />
			<Skeleton class="h-9 w-28" />
		</div>
		{@render rows(4)}
	{:else if variant === 'profile'}
		<div class="mx-auto max-w-3xl space-y-8">
			<div class="flex items-center gap-4">
				<Skeleton class="size-14 rounded-full" />
				<div class="space-y-2">
					<Skeleton class="h-6 w-40" />
					<Skeleton class="h-4 w-56" />
				</div>
			</div>
			<div class="grid gap-3 sm:grid-cols-2">
				<Skeleton class="h-24 rounded-xl" />
				<Skeleton class="h-24 rounded-xl" />
			</div>
			{@render rows(3)}
		</div>
	{:else if variant === 'table'}
		<div class="mb-6 flex gap-2">
			<Skeleton class="h-9 w-20" />
			<Skeleton class="h-9 w-24" />
			<Skeleton class="h-9 w-16" />
		</div>
		<div class="space-y-1 rounded-xl bg-card p-2">
			{#each range(5) as i (i)}
				<div class="grid grid-cols-[2fr_1.5fr_1fr_5rem] items-center gap-4 px-2 py-3">
					<div class="space-y-1.5">
						<Skeleton class="h-4 w-3/4" />
						<Skeleton class="h-3 w-1/2" />
					</div>
					<Skeleton class="h-4 w-4/5" />
					<Skeleton class="h-4 w-2/3" />
					<Skeleton class="h-6 w-16 rounded-md" />
				</div>
			{/each}
		</div>
	{/if}
</div>
