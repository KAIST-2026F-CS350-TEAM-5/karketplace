<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import type { RequestCloseReason, RequestStatus } from '@karketplace/contracts';
	import { createQuery } from '#lib/client/query.svelte.ts';
	import {
		parseRequestSearch,
		requestTitle,
		requestRestriction
	} from '#lib/client/request-board.ts';
	import { withSearchParams } from '#lib/client/search-params.ts';
	import DesignIcon from '#lib/components/app/design-icon.svelte';
	import FormAlert from '#lib/components/app/form-alert.svelte';
	import { CATEGORY_LABELS, CONDITION_LABELS, formatWon } from '#lib/components/app/item-labels.ts';
	import PageHeader from '#lib/components/app/page-header.svelte';
	import PageSkeleton from '#lib/components/app/page-skeleton.svelte';
	import StatePanel from '#lib/components/app/state-panel.svelte';
	import ReportDialog from '#lib/components/reports/report-dialog.svelte';
	import RequestOwnerActions from '#lib/components/requests/request-owner-actions.svelte';
	import RequestResponse from '#lib/components/requests/request-response.svelte';
	import { Badge } from '#lib/components/ui/badge/index.ts';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { useGateway } from '#lib/gateway/context.ts';
	import { AlertIcon } from '#lib/icons.ts';

	const gateway = useGateway();
	const id = $derived(page.params.requestId ?? '');
	const session = $derived(gateway.session);
	const user = $derived(session.status === 'authenticated' ? session.user : undefined);
	const search = $derived(parseRequestSearch(page.url.searchParams));
	const restriction = $derived(requestRestriction(user, 'COMMUNICATE'));
	const canEdit = $derived(!requestRestriction(user, 'POST_CONTENT'));
	const back = $derived({
		href: withSearchParams(resolve('/(app)/requests'), search),
		label: 'Back to requests'
	});
	const query = createQuery(
		gateway,
		() => ['request', id],
		(signal) => gateway.getRequest(id, signal)
	);

	const labels: Record<RequestStatus, string> = {
		ACTIVE: 'Active',
		FULFILLED: 'Fulfilled',
		CANCELED: 'Canceled',
		REMOVED: 'Removed'
	};
	const reasons: Record<RequestCloseReason, string> = {
		FULFILLED_BY_OWNER: 'The requester found what they needed.',
		CANCELED_BY_OWNER: 'The requester canceled this request.',
		EXPIRED: 'The deadline passed and the request expired.',
		REMOVED: 'This request was removed.'
	};
</script>

<svelte:head
	><title>{query.current.data ? requestTitle(query.current.data) : 'Request'} · Karketplace</title
	></svelte:head
>

<div class="market-surface space-y-3 p-5 sm:p-6">
	{#if query.current.status === 'ready'}
		{@const item = query.current.data}
		{@const isOwner = item.requester.id === user?.id}
		<PageHeader title={requestTitle(item)} {back}>
			{#snippet meta()}<Badge variant={item.status === 'ACTIVE' ? 'secondary' : 'outline'}
					>{labels[item.status]}</Badge
				>{/snippet}
		</PageHeader>
		<div class="space-y-5">
			<div class="flex flex-wrap items-center gap-3 border-b pb-3">
				<DesignIcon name="avatar" />
				<a
					class="min-w-0 font-semibold wrap-anywhere hover:underline"
					href={resolve('/(app)/users/[userId]', { userId: item.requester.id })}
					>{item.requester.displayName}</a
				>
				{#if user && !isOwner && item.status !== 'REMOVED'}
					<div class="ml-auto">
						{#key item.id}<ReportDialog
								targetType="REQUEST"
								targetId={item.id}
								targetLabel={requestTitle(item)}
							/>{/key}
					</div>
				{/if}
			</div>
			<p class="leading-relaxed wrap-anywhere whitespace-pre-line">{item.description}</p>
			<dl class="grid grid-cols-2 gap-4 rounded-xl bg-muted p-4 text-sm">
				{#if item.category}<div>
						<dt class="text-muted-foreground">Category</dt>
						<dd class="font-medium">{CATEGORY_LABELS[item.category]}</dd>
					</div>{/if}
				{#if item.maxPrice !== null}<div>
						<dt class="text-muted-foreground">Maximum budget</dt>
						<dd class="font-medium">{formatWon(item.maxPrice)}</dd>
					</div>{/if}
				{#if item.desiredCondition}<div>
						<dt class="text-muted-foreground">Desired condition</dt>
						<dd class="font-medium">{CONDITION_LABELS[item.desiredCondition]}</dd>
					</div>{/if}
				{#if item.deadline}<div>
						<dt class="text-muted-foreground">Deadline (Korea time)</dt>
						<dd class="font-medium"><time datetime={item.deadline}>{item.deadline}</time></dd>
					</div>{/if}
			</dl>
			{#if item.status !== 'ACTIVE'}
				<FormAlert tone="info"
					>{item.closeReason ? reasons[item.closeReason] : 'This request is closed.'}</FormAlert
				>
			{/if}
			{#if isOwner && item.status !== 'REMOVED'}
				{#key item.id}<RequestOwnerActions {item} {search} {canEdit} />{/key}
			{:else if !isOwner && item.status === 'ACTIVE'}
				{#if restriction}
					<FormAlert title="Messaging is restricted">{restriction.reason}</FormAlert>
				{:else}
					{#key item.id}<RequestResponse
							requestId={item.id}
							requesterName={item.requester.displayName}
						/>{/key}
				{/if}
			{/if}
		</div>
	{:else if query.current.status === 'error'}
		<PageHeader title="Request unavailable" {back} />
		<StatePanel
			icon={AlertIcon}
			title="Could not open this request"
			description={query.current.error.message}
			role="alert"
		>
			{#if query.current.error.code !== 'NOT_FOUND'}
				<Button variant="outline" onclick={() => void query.refetch()}>Try again</Button>
			{/if}
		</StatePanel>
	{:else}
		<PageSkeleton variant="detail" label="Loading request" />
	{/if}
</div>
