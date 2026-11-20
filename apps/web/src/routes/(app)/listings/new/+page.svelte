<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { postingRestriction } from '#lib/client/listing-editor.ts';
	import { parseListingSearch, withListingSearch } from '#lib/client/listing-search.ts';
	import FormAlert from '#lib/components/app/form-alert.svelte';
	import PageHeader from '#lib/components/app/page-header.svelte';
	import ListingForm from '#lib/components/listings/listing-form.svelte';
	import { useGateway } from '#lib/gateway/context.ts';

	const gateway = useGateway();
	const session = $derived(gateway.session);
	const restriction = $derived(
		postingRestriction(session.status === 'authenticated' ? session.user : undefined)
	);
	const search = $derived(parseListingSearch(page.url.searchParams));
	const back = $derived({
		href: withListingSearch(resolve('/(app)/listings'), search),
		label: 'Back to listings'
	});
</script>

<svelte:head><title>New listing · Karketplace</title></svelte:head>

<div class="mx-auto max-w-3xl">
	<PageHeader title="New listing" {back} />
	{#if restriction}
		<FormAlert class="mb-4" title="Posting is restricted">{restriction.reason}</FormAlert>
	{/if}
	<ListingForm {search} cancelHref={back.href} disabled={!!restriction} />
</div>
