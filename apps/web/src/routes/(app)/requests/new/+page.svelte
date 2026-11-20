<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { parseRequestSearch, requestRestriction } from '#lib/client/request-board.ts';
	import { withSearchParams } from '#lib/client/search-params.ts';
	import FormAlert from '#lib/components/app/form-alert.svelte';
	import PageHeader from '#lib/components/app/page-header.svelte';
	import RequestForm from '#lib/components/requests/request-form.svelte';
	import { useGateway } from '#lib/gateway/context.ts';

	const gateway = useGateway();
	const session = $derived(gateway.session);
	const restriction = $derived(
		requestRestriction(
			session.status === 'authenticated' ? session.user : undefined,
			'POST_CONTENT'
		)
	);
	const search = $derived(parseRequestSearch(page.url.searchParams));
	const back = $derived({
		href: withSearchParams(resolve('/(app)/requests'), search),
		label: 'Back to requests'
	});
</script>

<svelte:head><title>New request · Karketplace</title></svelte:head>

<div class="mx-auto max-w-3xl">
	<PageHeader title="New request" {back} />
	{#if restriction}<FormAlert class="mb-4" title="Posting is restricted"
			>{restriction.reason}</FormAlert
		>{/if}
	<RequestForm {search} cancelHref={back.href} disabled={!!restriction} />
</div>
