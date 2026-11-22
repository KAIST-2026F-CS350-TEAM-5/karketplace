<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { CURSOR_MAX } from '@karketplace/contracts';
	import { createQuery } from '#lib/client/query.svelte.ts';
	import { withSearchParams } from '#lib/client/search-params.ts';
	import DesignIcon from '#lib/components/app/design-icon.svelte';
	import { marketAge } from '#lib/components/app/market-age.ts';
	import StatePanel from '#lib/components/app/state-panel.svelte';
	import { conversationSubject } from '#lib/components/conversations/conversation-display.ts';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { useGateway } from '#lib/gateway/context.ts';
	import { AlertIcon, InfoIcon } from '#lib/icons.ts';

	let { sidebar = false }: { sidebar?: boolean } = $props();
	const kinds = [
		{ value: 'all', label: 'All' },
		{ value: 'LISTING', label: 'Item' },
		{ value: 'REQUEST', label: 'Request' }
	] as const;
	let kind = $state<(typeof kinds)[number]['value']>('all');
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

{#if sidebar}<h2 class="sr-only">Messages</h2>{:else}<h1 class="market-heading mb-5">
		Messages
	</h1>{/if}
<div class="market-filter-bar mb-3" aria-label="Conversation type">
	{#each kinds as filter (filter.value)}
		<button
			type="button"
			class="choice-chip"
			aria-pressed={filter.value === kind}
			onclick={() => (kind = filter.value)}>{filter.label}</button
		>
	{/each}
</div>

<div class="space-y-4">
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
		{@const visible = kind === 'all' ? items : items.filter((item) => item.subject.kind === kind)}
		{#if visible.length}
			<ul class="market-chat-list" aria-label="Conversations">
				{#each visible as item (item.id)}
					{@const subject = conversationSubject(item.subject)}
					<li>
						<a
							href={withSearchParams(
								resolve('/(app)/conversations/[conversationId]', { conversationId: item.id }),
								{ cursor }
							)}
							class="market-chat-row"
							aria-current={page.params.conversationId === item.id ? 'page' : undefined}
						>
							<div
								class="flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-muted"
							>
								{#if item.subject.kind === 'LISTING' && item.subject.listing.imageUrl}
									<img
										src={item.subject.listing.imageUrl}
										alt=""
										class="size-full object-cover"
										loading="lazy"
									/>
								{:else}
									<DesignIcon name={item.subject.kind === 'LISTING' ? 'listing' : 'request'} />
								{/if}
							</div>
							<div class="min-w-0 flex-1 space-y-1">
								<p class="truncate font-semibold">{item.counterpart.displayName}</p>
								<p class="truncate text-sm">{subject.label} · {subject.title}</p>
								<p class="truncate text-sm text-muted-foreground">
									{item.lastMessage?.body ?? 'No messages yet'}
								</p>
							</div>
							<div class="space-y-1 text-right text-xs text-muted-foreground">
								<time datetime={item.updatedAt}>{marketAge(item.updatedAt)}</time>
								{#if item.unreadCount > 0}
									<p
										class="rounded-full bg-primary px-2 py-1 font-semibold text-primary-foreground"
									>
										{item.unreadCount} unread
									</p>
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
				title={kind === 'all' ? 'No conversations yet' : 'No matching conversations on this page'}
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
