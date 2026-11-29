<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import type { AppNotification } from '@karketplace/contracts';
	import { createAction } from '#lib/client/action.svelte.ts';
	import { localAppDestination } from '#lib/client/auth-paths.ts';
	import { createQuery, principalKey } from '#lib/client/query.svelte.ts';
	import { withSearchParams } from '#lib/client/search-params.ts';
	import FormAlert from '#lib/components/app/form-alert.svelte';
	import { marketAge } from '#lib/components/app/market-age.ts';
	import PageHeader from '#lib/components/app/page-header.svelte';
	import StatePanel from '#lib/components/app/state-panel.svelte';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { useGateway } from '#lib/gateway/context.ts';
	import { AlertIcon, BellIcon } from '#lib/icons.ts';

	const gateway = useGateway();
	const path = resolve('/(app)/notifications');
	const cursor = $derived(page.url.searchParams.get('cursor') || undefined);
	const inbox = createQuery(
		gateway,
		() => ['notifications', cursor],
		(signal) => gateway.listNotifications(cursor, signal)
	);
	const markRead = createAction(gateway, (id?: string) =>
		id === undefined ? gateway.markAllNotificationsRead() : gateway.markNotificationRead(id)
	);
	let unavailable = $state(false);

	async function open(item: AppNotification) {
		if (markRead.pending) return;
		markRead.reset();
		unavailable = false;
		const owner = principalKey(gateway);
		const inboxUrl = page.url.href;
		const target = await localAppDestination(page.url.origin, item.href);
		if (owner !== principalKey(gateway) || page.url.href !== inboxUrl) return;
		if (!item.readAt && !(await markRead.submit(item.id))?.ok) return;
		if (owner !== principalKey(gateway) || page.url.href !== inboxUrl) return;
		if (target) {
			// localAppDestination verifies the same-origin SvelteKit route.
			// eslint-disable-next-line svelte/no-navigation-without-resolve
			await goto(target);
		} else unavailable = true;
	}

	function readAll() {
		unavailable = false;
		void markRead.submit();
	}
</script>

<svelte:head><title>Notifications · Karketplace</title></svelte:head>

<div class="mx-auto max-w-3xl">
	<PageHeader title="Notifications">
		{#snippet actions()}
			{#if inbox.current.data?.data.length}
				<Button
					variant="outline"
					size="sm"
					class="bg-background"
					disabled={markRead.pending}
					onclick={readAll}>Mark all as read</Button
				>
			{/if}
		{/snippet}
	</PageHeader>
	{#if markRead.error}<FormAlert>{markRead.error.message}</FormAlert>{/if}
	{#if unavailable}<p role="status" class="mb-3 text-sm text-muted-foreground">
			This notification’s destination is unavailable.
		</p>{/if}
	{#if inbox.current.status === 'ready'}
		{#if inbox.current.data.data.length}
			<ul class="space-y-2" aria-label="Inbox">
				{#each inbox.current.data.data as item (item.id)}
					<li>
						<button
							type="button"
							class="market-surface flex w-full gap-3 border p-4 text-start hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
							disabled={markRead.pending}
							onclick={() => open(item)}
						>
							<span
								class={['mt-2 size-2 shrink-0 rounded-full', !item.readAt && 'bg-primary']}
								aria-hidden="true"
							></span>
							<span class="min-w-0 flex-1 space-y-1">
								<span class="flex flex-wrap items-baseline justify-between gap-x-3">
									<span class={['text-base wrap-anywhere', !item.readAt && 'font-semibold']}>
										{item.title}{#if !item.readAt}<span class="sr-only"> (unread)</span>{/if}
									</span>
									<time class="text-xs text-muted-foreground" datetime={item.createdAt}
										>{marketAge(item.createdAt)}</time
									>
								</span>
								<span class="block text-base wrap-anywhere text-muted-foreground">{item.body}</span>
							</span>
						</button>
					</li>
				{/each}
			</ul>
		{:else}
			<StatePanel icon={BellIcon} title="No notifications" />
		{/if}
		<nav class="mt-4 flex flex-wrap gap-2" aria-label="Notification pages">
			{#if cursor}
				<Button size="sm" variant="outline" class="bg-background" href={path}>First page</Button>
			{/if}
			{#if inbox.current.data.page.nextCursor}
				<Button
					size="sm"
					variant="outline"
					class="bg-background"
					href={withSearchParams(path, { cursor: inbox.current.data.page.nextCursor })}
					>Next page</Button
				>
			{/if}
		</nav>
	{:else if inbox.current.status === 'error'}
		<StatePanel
			icon={AlertIcon}
			title="Notifications unavailable"
			description={inbox.current.error.message}
			role="alert"
		>
			<Button variant="outline" class="bg-background" onclick={() => void inbox.refetch()}
				>Try again</Button
			>
		</StatePanel>
	{:else}
		<p role="status" class="text-sm text-muted-foreground">Loading notifications…</p>
	{/if}
</div>
