<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { REPORT_STATUSES, type ReportStatus } from '@karketplace/contracts';
	import { createQuery } from '#lib/client/query.svelte.ts';
	import { withSearchParams } from '#lib/client/search-params.ts';
	import { marketAge } from '#lib/components/app/market-age.ts';
	import PageHeader from '#lib/components/app/page-header.svelte';
	import StatePanel from '#lib/components/app/state-panel.svelte';
	import {
		REPORT_REASON_LABELS,
		REPORT_STATUS_LABELS,
		REPORT_TARGET_LABELS
	} from '#lib/components/reports/report-labels.ts';
	import { Badge } from '#lib/components/ui/badge/index.ts';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { useGateway } from '#lib/gateway/context.ts';
	import { AlertIcon } from '#lib/icons.ts';

	const gateway = useGateway();
	const route = resolve('/(app)/admin/reports');
	const status = $derived(
		REPORT_STATUSES.find((value) => value === page.url.searchParams.get('status'))
	);
	const cursor = $derived(page.url.searchParams.get('cursor') || undefined);
	const statuses: readonly (ReportStatus | undefined)[] = [undefined, ...REPORT_STATUSES];
	const reports = createQuery(
		gateway,
		() => ['reports', 'list', status, cursor],
		(signal) => gateway.listReports(status, cursor, signal)
	);
</script>

<svelte:head><title>Reports · Karketplace</title></svelte:head>

<div class="mx-auto max-w-4xl space-y-4">
	<PageHeader title="Reports" />
	<nav class="flex flex-wrap gap-2" aria-label="Filter reports">
		{#each statuses as filter (filter)}
			<Button
				size="sm"
				variant={status === filter ? 'default' : 'outline'}
				href={withSearchParams(route, { status: filter })}
				aria-current={status === filter ? 'page' : undefined}
				>{filter ? REPORT_STATUS_LABELS[filter] : 'All'}</Button
			>
		{/each}
	</nav>
	{#if reports.current.status === 'ready'}
		{@const items = reports.current.data.data}
		{@const next = reports.current.data.page.nextCursor}
		{#if items.length}
			<ul class="space-y-2" aria-label="Reports">
				{#each items as report (report.id)}
					<li>
						<a
							href={resolve('/(app)/admin/reports/[reportId]', { reportId: report.id })}
							class="market-surface block space-y-1 border p-4 transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
						>
							<div class="flex flex-wrap items-start justify-between gap-2">
								<p class="text-sm font-semibold wrap-anywhere">{report.target.title}</p>
								<Badge variant={report.status === 'OPEN' ? 'secondary' : 'outline'}
									>{REPORT_STATUS_LABELS[report.status]}</Badge
								>
							</div>
							<p class="text-sm text-muted-foreground">
								{REPORT_TARGET_LABELS[report.target.type]} · {REPORT_REASON_LABELS[report.reason]}
							</p>
							<p class="text-xs wrap-anywhere text-muted-foreground">
								{report.reporter.displayName} ·
								<time datetime={report.createdAt}>{marketAge(report.createdAt)}</time>
							</p>
						</a>
					</li>
				{/each}
			</ul>
		{:else}
			<StatePanel icon={AlertIcon} title="No reports found" />
		{/if}
		{#if cursor || next}
			<nav class="flex flex-wrap gap-2" aria-label="Report pages">
				{#if cursor}<Button size="sm" variant="outline" href={withSearchParams(route, { status })}
						>First page</Button
					>{/if}
				{#if next && next !== cursor}<Button
						size="sm"
						variant="outline"
						href={withSearchParams(route, { status, cursor: next })}>Next page</Button
					>{/if}
			</nav>
		{/if}
	{:else if reports.current.status === 'error'}
		<StatePanel
			icon={AlertIcon}
			title="Reports unavailable"
			description={reports.current.error.message}
			role="alert"
		>
			<Button variant="outline" onclick={() => void reports.refetch()}>Try again</Button>
		</StatePanel>
	{:else}
		<p role="status" class="text-sm text-muted-foreground">Loading reports…</p>
	{/if}
</div>
