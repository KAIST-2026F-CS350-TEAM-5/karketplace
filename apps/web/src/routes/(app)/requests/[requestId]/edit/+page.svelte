<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { createQuery } from '#lib/client/query.svelte.ts';
	import { parseRequestSearch, requestRestriction } from '#lib/client/request-board.ts';
	import { withSearchParams } from '#lib/client/search-params.ts';
	import FormAlert from '#lib/components/app/form-alert.svelte';
	import PageHeader from '#lib/components/app/page-header.svelte';
	import PageSkeleton from '#lib/components/app/page-skeleton.svelte';
	import StatePanel from '#lib/components/app/state-panel.svelte';
	import RequestForm from '#lib/components/requests/request-form.svelte';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { useGateway } from '#lib/gateway/context.ts';
	import { AlertIcon } from '#lib/icons.ts';

	const gateway = useGateway();
	const id = $derived(page.params.requestId ?? '');
	const session = $derived(gateway.session);
	const user = $derived(session.status === 'authenticated' ? session.user : undefined);
	const restriction = $derived(requestRestriction(user, 'POST_CONTENT'));
	const search = $derived(parseRequestSearch(page.url.searchParams));
	const back = $derived({
		href: withSearchParams(resolve('/(app)/requests/[requestId]', { requestId: id }), search),
		label: 'Back to request'
	});
	const query = createQuery(
		gateway,
		() => ['request', id],
		(signal) => gateway.getRequest(id, signal)
	);
</script>

<svelte:head><title>Edit request · Karketplace</title></svelte:head>

<div class="mx-auto max-w-3xl">
	<PageHeader title="Edit request" {back} />
	{#if query.current.status === 'ready'}
		{@const item = query.current.data}
		{#if item.requester.id !== user?.id}
			<StatePanel icon={AlertIcon} title="Only the requester can edit this request" role="alert" />
		{:else if item.status !== 'ACTIVE'}
			<StatePanel icon={AlertIcon} title="This request is closed" role="alert" />
		{:else}
			{#if restriction}<FormAlert class="mb-4" title="Editing is restricted"
					>{restriction.reason}</FormAlert
				>{/if}
			{#key item.id}
				<RequestForm {item} {search} cancelHref={back.href} disabled={!!restriction} />
			{/key}
		{/if}
	{:else if query.current.status === 'error'}
		<StatePanel
			icon={AlertIcon}
			title="Request unavailable"
			description={query.current.error.message}
			role="alert"
		>
			{#if query.current.error.code !== 'NOT_FOUND'}
				<Button variant="outline" onclick={() => void query.refetch()}>Try again</Button>
			{/if}
		</StatePanel>
	{:else}
		<PageSkeleton variant="form" label="Loading request" />
	{/if}
</div>
