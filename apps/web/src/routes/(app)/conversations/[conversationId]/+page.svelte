<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { createQuery } from '#lib/client/query.svelte.ts';
	import { withSearchParams } from '#lib/client/search-params.ts';
	import PageHeader from '#lib/components/app/page-header.svelte';
	import StatePanel from '#lib/components/app/state-panel.svelte';
	import { conversationSubject } from '#lib/components/conversations/conversation-display.ts';
	import ConversationThread from '#lib/components/conversations/conversation-thread.svelte';
	import ExchangePanel from '#lib/components/conversations/exchange-panel.svelte';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { useGateway } from '#lib/gateway/context.ts';
	import { AlertIcon } from '#lib/icons.ts';

	const gateway = useGateway();
	const id = $derived(page.params.conversationId ?? '');
	const cursor = $derived(page.url.searchParams.get('cursor') || undefined);
	const back = $derived({
		href: withSearchParams(resolve('/(app)/conversations'), { cursor }),
		label: 'Back to messages'
	});
	const conversation = createQuery(
		gateway,
		() => ['conversations', 'thread', id],
		(signal) => gateway.getConversation(id, signal)
	);
</script>

<svelte:head><title>Conversation · Karketplace</title></svelte:head>

<div class="market-thread">
	{#if conversation.current.status === 'ready' && gateway.session.status === 'authenticated'}
		{@const thread = conversation.current.data}
		{@const viewerId = gateway.session.user.id}
		{@const counterpart = viewerId === thread.owner.id ? thread.counterpart : thread.owner}
		{@const subject = conversationSubject(thread.subject)}
		<div class="border-b px-4 pt-4">
			<PageHeader title={counterpart.displayName} {back}>
				{#snippet meta()}
					<a
						href={subject.href}
						class="text-sm wrap-anywhere text-muted-foreground underline underline-offset-4 hover:text-foreground"
					>
						{subject.label} · {subject.title}
					</a>
				{/snippet}
			</PageHeader>
		</div>
		{#key viewerId + ':' + thread.id}
			{#if thread.subject.kind === 'LISTING' && (thread.canStartExchange || thread.transaction)}
				<div class="border-b p-3 sm:px-4">
					<ExchangePanel {thread} {viewerId} refresh={conversation.refetch} />
				</div>
			{/if}
			<ConversationThread {thread} {viewerId} counterpartName={counterpart.displayName} />
		{/key}
	{:else if conversation.current.status === 'error'}
		{@const unavailable = conversation.current.error.code === 'NOT_FOUND'}
		<PageHeader title="Conversation" {back} />
		<StatePanel
			icon={AlertIcon}
			title={unavailable ? 'Conversation unavailable' : 'Conversation could not be loaded'}
			description={unavailable ? undefined : conversation.current.error.message}
			role="alert"
		>
			{#if !unavailable}
				<Button variant="outline" onclick={() => void conversation.refetch()}>Try again</Button>
			{/if}
		</StatePanel>
	{:else}
		<PageHeader title="Conversation" {back} />
		<p role="status" class="py-8 text-sm text-muted-foreground">Loading conversation…</p>
	{/if}
</div>
