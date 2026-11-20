<script lang="ts">
	import { tick } from 'svelte';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import type { GatewayError, Listing } from '@karketplace/contracts';
	import { isListingEditable, postingRestriction } from '#lib/client/listing-editor.ts';
	import { parseListingSearch, withListingSearch } from '#lib/client/listing-search.ts';
	import { createQuery } from '#lib/client/query.svelte.ts';
	import FormAlert from '#lib/components/app/form-alert.svelte';
	import PageHeader from '#lib/components/app/page-header.svelte';
	import PageSkeleton from '#lib/components/app/page-skeleton.svelte';
	import StatePanel from '#lib/components/app/state-panel.svelte';
	import ListingForm from '#lib/components/listings/listing-form.svelte';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { useGateway } from '#lib/gateway/context.ts';
	import { AlertIcon } from '#lib/icons.ts';

	const gateway = useGateway();
	const id = $derived(page.params.itemId ?? '');
	const session = $derived(gateway.session);
	const user = $derived(session.status === 'authenticated' ? session.user : undefined);
	const restriction = $derived(postingRestriction(user));
	const search = $derived(parseListingSearch(page.url.searchParams));
	const back = $derived({
		href: withListingSearch(resolve('/(app)/listings/[itemId]', { itemId: id }), search),
		label: 'Back to listing'
	});
	const query = createQuery(
		gateway,
		() => ['listing', id],
		(signal) => gateway.getListing(id, signal)
	);
	let editor = $state.raw<{ routeId: string; listing: Listing }>();

	$effect(() => {
		const current = query.current;
		if (current.status === 'ready' && editor?.routeId !== id)
			editor = { routeId: id, listing: current.data };
	});

	async function loadLatest(): Promise<GatewayError | null> {
		const opened = editor;
		await query.refetch();
		await tick();
		if (opened !== editor || opened?.routeId !== id) return null;
		const current = query.current;
		if (current.status === 'error') return current.error;
		if (current.status !== 'ready')
			return { code: 'UNKNOWN', message: 'Could not load the current listing. Try again.' };
		editor = { routeId: id, listing: current.data };
		return null;
	}
</script>

<svelte:head><title>Edit listing · Karketplace</title></svelte:head>

<div class="mx-auto max-w-3xl">
	<PageHeader title="Edit listing" {back} />
	{#if editor?.routeId === id}
		{#if editor.listing.owner.id !== user?.id}
			<StatePanel
				icon={AlertIcon}
				title="You can’t edit this listing"
				description="Only the student who posted the listing can edit it."
				role="alert"
			/>
		{:else if !isListingEditable(editor.listing.status)}
			<StatePanel icon={AlertIcon} title="This listing can no longer be edited" role="alert" />
		{:else}
			{#if restriction}<FormAlert class="mb-4" title="Editing is restricted"
					>{restriction.reason}</FormAlert
				>{/if}
			{#key editor}
				<ListingForm
					listing={editor.listing}
					{search}
					cancelHref={back.href}
					disabled={!!restriction}
					{loadLatest}
				/>
			{/key}
		{/if}
	{:else if query.current.status === 'error'}
		<StatePanel
			icon={AlertIcon}
			title="Listing unavailable"
			description={query.current.error.message}
			role="alert"
		>
			{#if query.current.error.code !== 'NOT_FOUND'}
				<Button variant="outline" onclick={() => void query.refetch()}>Try again</Button>
			{/if}
		</StatePanel>
	{:else}
		<PageSkeleton variant="form" label="Loading listing" />
	{/if}
</div>
