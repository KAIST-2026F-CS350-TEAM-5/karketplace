<script lang="ts">
	import { resolve } from '$app/paths';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { createQuery } from '#lib/client/query.svelte.ts';
	import { withSearchParams } from '#lib/client/search-params.ts';
	import DesignIcon from '#lib/components/app/design-icon.svelte';
	import Icon from '#lib/components/app/icon.svelte';
	import PageHeader from '#lib/components/app/page-header.svelte';
	import StatePanel from '#lib/components/app/state-panel.svelte';
	import ReportDialog from '#lib/components/reports/report-dialog.svelte';
	import ReviewList from '#lib/components/reviews/review-list.svelte';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { useGateway } from '#lib/gateway/context.ts';
	import { AlertIcon, ChevronLeftIcon } from '#lib/icons.ts';

	function goBack() {
		if (window.history.length > 1) window.history.back();
		else void goto(resolve('/(app)/listings'));
	}

	const gateway = useGateway();
	const userId = $derived(page.params.userId ?? '');
	const cursor = $derived(page.url.searchParams.get('cursor') || undefined);
	const profilePath = $derived(resolve('/(app)/users/[userId]', { userId }));
	const profile = createQuery(
		gateway,
		() => ['profile', userId],
		(signal) => gateway.getProfile(userId, signal)
	);
	const reviews = createQuery(
		gateway,
		() => ['profile', userId, 'reviews', cursor],
		(signal) => gateway.listUserReviews(userId, cursor, signal)
	);
</script>

<svelte:head><title>Profile · Karketplace</title></svelte:head>

<div class="mx-auto max-w-3xl">
	<Button variant="ghost" size="sm" class="mb-4 gap-1" onclick={goBack}>
		<Icon icon={ChevronLeftIcon} class="size-4" />
		Back
	</Button>
	{#if profile.current.status === 'ready'}
		{@const person = profile.current.data}
		<PageHeader title={person.displayName}>
			{#snippet meta()}
				<DesignIcon name="avatar" />
			{/snippet}
			{#snippet actions()}
				{#if gateway.session.status === 'authenticated' && gateway.session.user.id !== person.id}
					{#key person.id}<ReportDialog
							targetType="USER"
							targetId={person.id}
							targetLabel={person.displayName}
						/>{/key}
				{/if}
			{/snippet}
		</PageHeader>
		<dl class="market-profile-links mb-6">
			{#each [{ label: 'Seller rating', summary: person.sellerRating }, { label: 'Buyer rating', summary: person.buyerRating }] as item (item.label)}
				<div class="market-profile-link">
					<dt>{item.label}</dt>
					<dd class="text-sm">
						{item.summary.average === null
							? 'No ratings yet'
							: `${item.summary.average.toFixed(1)} / 5 · ${item.summary.count} ${item.summary.count === 1 ? 'review' : 'reviews'}`}
					</dd>
				</div>
			{/each}
		</dl>
		<section class="market-surface space-y-3 p-4" aria-labelledby="profile-reviews-title">
			<h2 id="profile-reviews-title" class="font-semibold">Received reviews</h2>
			{#if reviews.current.status === 'ready'}
				<ReviewList reviews={reviews.current.data.data} />
				<div class="flex flex-wrap gap-2">
					{#if cursor}<Button variant="outline" size="sm" href={profilePath}>First page</Button
						>{/if}
					{#if reviews.current.data.page.nextCursor}
						<Button
							variant="outline"
							size="sm"
							href={withSearchParams(profilePath, { cursor: reviews.current.data.page.nextCursor })}
							>Next page</Button
						>
					{/if}
				</div>
			{:else if reviews.current.status === 'error'}
				<p role="alert" class="text-sm text-destructive">{reviews.current.error.message}</p>
				<Button variant="outline" size="sm" onclick={() => void reviews.refetch()}>Try again</Button
				>
			{:else}
				<p role="status" class="text-sm text-muted-foreground">Loading reviews…</p>
			{/if}
		</section>
	{:else if profile.current.status === 'error'}
		<StatePanel
			icon={AlertIcon}
			title="Profile unavailable"
			description={profile.current.error.message}
			role="alert"
		>
			<Button variant="outline" href={resolve('/(app)/listings')}>Back to listings</Button>
		</StatePanel>
	{:else}
		<p role="status" class="text-sm text-muted-foreground">Loading profile…</p>
	{/if}
</div>
