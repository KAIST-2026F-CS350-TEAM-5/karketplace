<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { CURSOR_MAX } from '@karketplace/contracts';
	import { createQuery } from '#lib/client/query.svelte.ts';
	import { withSearchParams } from '#lib/client/search-params.ts';
	import PageHeader from '#lib/components/app/page-header.svelte';
	import StatePanel from '#lib/components/app/state-panel.svelte';
	import {
		conversationSubject,
		messageTime
	} from '#lib/components/conversations/conversation-display.ts';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { useGateway } from '#lib/gateway/context.ts';
	import { AlertIcon, InfoIcon } from '#lib/icons.ts';

	const gateway = useGateway();
	const firstPage = resolve('/(app)/conversations');
	const cursor = $derived.by(() => {
		const value = page.url.searchParams.get('cursor');
		return value && value.length <= CURSOR_MAX ? value : undefined;
	});
	const conversations = createQuery(
		gateway,
		() => ['conversations', 'list', cursor],
		(signal) => gateway.listConversations(cursor, signal)
	);
</script>

<svelte:head><title>Messages · Karketplace</title></svelte:head>

<PageHeader title="Messages" />

<div class="max-w-3xl space-y-4">
	{#if conversations.current.status === 'error'}
		<StatePanel
			icon={AlertIcon}
			title="Conversations could not be loaded"
			description={conversations.current.error.message}
			role="alert"
		>
			<Button variant="outline" onclick={() => void conversations.refetch()}>Try again</Button>
			{#if cursor}<Button variant="ghost" href={firstPage}>First page</Button>{/if}
		</StatePanel>
	{:else if conversations.current.status === 'ready'}
		{@const {
			data: items,
			page: { nextCursor }
		} = conversations.current.data}
		{#if items.length}
			<ul class="divide-y divide-border rounded-xl border bg-card" aria-label="Conversations">
				{#each items as item (item.id)}
					{@const subject = conversationSubject(item.subject)}
					<li>
						<a
							href={withSearchParams(
								resolve('/(app)/conversations/[conversationId]', { conversationId: item.id }),
								{ cursor }
							)}
							class="grid min-h-20 grid-cols-[minmax(0,1fr)_auto] gap-2 rounded-xl px-4 py-3 hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring"
						>
							<div class="min-w-0 space-y-1">
								<p class="truncate font-semibold">{item.counterpart.displayName}</p>
								<p class="truncate text-sm">{subject.label} · {subject.title}</p>
								<p class="truncate text-sm text-muted-foreground">
									{item.lastMessage?.body ?? 'No messages yet'}
								</p>
							</div>
							<div class="space-y-1 text-right text-xs text-muted-foreground">
								<time datetime={item.updatedAt}>{messageTime.format(new Date(item.updatedAt))}</time
								>
								{#if item.unreadCount > 0}
									<p class="font-semibold text-foreground">{item.unreadCount} unread</p>
								{/if}
								{#if item.readOnly}<p>Read only</p>{/if}
							</div>
						</a>
					</li>
				{/each}
			</ul>
		{:else}
			<StatePanel
				icon={InfoIcon}
				title="No conversations yet"
				description="Start a conversation from a listing or item request."
			/>
		{/if}
		{#if cursor || (nextCursor && nextCursor !== cursor)}
			<nav aria-label="Conversation pages" class="flex flex-wrap justify-end gap-2">
				{#if cursor}<Button href={firstPage} variant="outline">First page</Button>{/if}
				{#if nextCursor && nextCursor !== cursor}
					<Button variant="outline" href={withSearchParams(firstPage, { cursor: nextCursor })}
						>Next page</Button
					>
				{/if}
			</nav>
		{/if}
	{:else}
		<p role="status" class="py-8 text-sm text-muted-foreground">Loading conversations…</p>
	{/if}
</div>
