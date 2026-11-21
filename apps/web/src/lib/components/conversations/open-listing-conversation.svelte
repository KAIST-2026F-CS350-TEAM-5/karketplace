<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { createAction } from '#lib/client/action.svelte.ts';
	import FormAlert from '#lib/components/app/form-alert.svelte';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { useGateway } from '#lib/gateway/context.ts';

	let { listingId, label }: { listingId: string; label: string } = $props();
	const gateway = useGateway();
	const open = createAction(gateway, (id: string) => gateway.openListingConversation(id));
	const restricted = $derived(
		gateway.session.status === 'authenticated' &&
			gateway.session.user.restrictions.some(
				({ scope }) => scope === 'COMMUNICATE' || scope === 'ALL'
			)
	);

	async function openConversation() {
		const result = await open.submit(listingId);
		if (result?.ok) await goto(resolve('/(app)/conversations/[conversationId]', result.data));
	}
</script>

<div class="space-y-2">
	{#if open.error}<FormAlert>{open.error.message}</FormAlert>{/if}
	<Button
		size="lg"
		class="h-12 w-full rounded-full"
		disabled={open.pending || restricted}
		onclick={openConversation}
	>
		{open.pending ? 'Opening conversation…' : label}
	</Button>
	{#if restricted}
		<p class="text-sm text-muted-foreground">Your account is restricted from sending messages.</p>
	{/if}
</div>
