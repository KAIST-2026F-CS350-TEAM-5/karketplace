<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import type { ReportTargetPreview } from '@karketplace/contracts';
	import { createQuery } from '#lib/client/query.svelte.ts';
	import FormAlert from '#lib/components/app/form-alert.svelte';
	import { marketAge } from '#lib/components/app/market-age.ts';
	import PageHeader from '#lib/components/app/page-header.svelte';
	import StatePanel from '#lib/components/app/state-panel.svelte';
	import ReportDecisions from '#lib/components/reports/report-decisions.svelte';
	import {
		MODERATION_ACTION_LABELS,
		REPORT_REASON_LABELS,
		REPORT_STATUS_LABELS,
		REPORT_TARGET_LABELS
	} from '#lib/components/reports/report-labels.ts';
	import { Badge } from '#lib/components/ui/badge/index.ts';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { useGateway } from '#lib/gateway/context.ts';
	import { AlertIcon } from '#lib/icons.ts';

	const gateway = useGateway();
	const id = $derived(page.params.reportId ?? '');
	const query = createQuery(
		gateway,
		() => ['reports', 'detail', id],
		(signal) => gateway.getReport(id, signal)
	);

	function targetPath(target: ReportTargetPreview) {
		switch (target.type) {
			case 'LISTING':
				return resolve('/(app)/listings/[itemId]', { itemId: target.id });
			case 'REQUEST':
				return resolve('/(app)/requests/[requestId]', { requestId: target.id });
			case 'USER':
				return resolve('/(app)/users/[userId]', { userId: target.id });
		}
	}
</script>

<svelte:head><title>Report details · Karketplace</title></svelte:head>

<div class="mx-auto max-w-5xl">
	{#if query.current.status === 'ready'}
		{@const report = query.current.data}
		<PageHeader
			title={REPORT_REASON_LABELS[report.reason]}
			back={{ href: resolve('/(app)/admin/reports'), label: 'Back to reports' }}
		>
			{#snippet meta()}
				<Badge variant={report.status === 'OPEN' ? 'secondary' : 'outline'}
					>{REPORT_STATUS_LABELS[report.status]}</Badge
				>
			{/snippet}
		</PageHeader>
		<div class="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(18rem,1fr)]">
			<div class="space-y-4">
				<section class="market-surface space-y-3 border p-4" aria-labelledby="report-target">
					<h2 id="report-target" class="font-semibold">
						Reported {REPORT_TARGET_LABELS[report.target.type].toLowerCase()}
					</h2>
					{#if report.target.status === 'REMOVED'}
						<p class="font-medium wrap-anywhere">
							{report.target.title}
							<Badge variant="outline">Removed</Badge>
						</p>
					{:else}
						<a
							class="block font-medium wrap-anywhere hover:underline"
							href={targetPath(report.target)}>{report.target.title}</a
						>
					{/if}
					{#if report.target.excerpt}<p
							class="text-sm wrap-anywhere whitespace-pre-wrap text-muted-foreground"
						>
							{report.target.excerpt}
						</p>{/if}
					<p class="text-sm wrap-anywhere">
						Account involved ·
						<a
							class="font-medium hover:underline"
							href={resolve('/(app)/users/[userId]', { userId: report.target.owner.id })}
							>{report.target.owner.displayName}</a
						>
					</p>
				</section>
				<section class="market-surface space-y-3 border p-4" aria-labelledby="report-details">
					<h2 id="report-details" class="font-semibold">Report details</h2>
					<p class="text-sm wrap-anywhere text-muted-foreground">
						{report.reporter.displayName} ·
						<time datetime={report.createdAt}>{marketAge(report.createdAt)}</time>
					</p>
					<p class="text-sm wrap-anywhere whitespace-pre-wrap">
						{report.details ?? 'No additional details provided.'}
					</p>
				</section>
				<section class="market-surface space-y-3 border p-4" aria-labelledby="report-history">
					<h2 id="report-history" class="font-semibold">Action history</h2>
					{#if report.actions.length}
						<ol class="divide-y">
							{#each report.actions as action (action.id)}
								<li class="space-y-1 py-2 text-sm">
									<p class="font-medium">{MODERATION_ACTION_LABELS[action.type]}</p>
									<p class="wrap-anywhere whitespace-pre-wrap">{action.note}</p>
									<time class="text-xs text-muted-foreground" datetime={action.createdAt}
										>{marketAge(action.createdAt)}</time
									>
								</li>
							{/each}
						</ol>
					{:else}
						<p class="text-sm text-muted-foreground">No actions recorded.</p>
					{/if}
					{#if report.status === 'RESOLVED'}
						<FormAlert tone="success" title="Resolution">
							<p class="wrap-anywhere whitespace-pre-wrap">{report.resolutionNote}</p>
							{#if report.resolvedBy}
								<p>
									{report.resolvedBy.displayName}{#if report.resolvedAt}
										· <time datetime={report.resolvedAt}>{marketAge(report.resolvedAt)}</time>{/if}
								</p>
							{/if}
						</FormAlert>
					{/if}
				</section>
			</div>
			<div class="space-y-4">
				{#key report.id}<ReportDecisions {report} />{/key}
			</div>
		</div>
	{:else if query.current.status === 'error'}
		<StatePanel
			icon={AlertIcon}
			title="Report unavailable"
			description={query.current.error.message}
			role="alert"
		>
			<Button variant="outline" href={resolve('/(app)/admin/reports')}>Back to reports</Button>
			{#if query.current.error.code !== 'NOT_FOUND'}
				<Button variant="outline" onclick={() => void query.refetch()}>Try again</Button>
			{/if}
		</StatePanel>
	{:else}
		<p role="status" class="text-sm text-muted-foreground">Loading report…</p>
	{/if}
</div>
