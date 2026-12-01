<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { useQueryClient } from '@tanstack/svelte-query';
	import { untrack } from 'svelte';
	import { withAuthReturn } from '#lib/client/auth-paths.ts';
	import { createQuery, principalKey, QUERY_ROOT } from '#lib/client/query.svelte.ts';
	import AppShell from '#lib/components/app/app-shell.svelte';
	import Icon from '#lib/components/app/icon.svelte';
	import type { NavigationItem } from '#lib/components/app/navigation.ts';
	import AuthCard from '#lib/components/auth/auth-card.svelte';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { useGateway } from '#lib/gateway/context.ts';
	import { subscribeMarketplaceUpdates } from '#lib/gateway/marketplace-updates.ts';
	import { AlertIcon, BellIcon, ShoppingBagIcon } from '#lib/icons.ts';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();
	const gateway = useGateway();
	const client = useQueryClient();
	const session = $derived(gateway.session);
	const account = $derived(session.status === 'authenticated' ? principalKey(gateway) : null);
	const unread = createQuery(
		gateway,
		() => ['unread-counts'],
		(signal) => gateway.getUnreadCounts(signal)
	);
	const unreadNotifications = $derived(unread.current.data?.notifications ?? 0);
	const inMessages = $derived(
		page.route.id?.startsWith('/(app)/conversations') ||
			page.route.id?.startsWith('/(app)/transactions')
	);
	const inActivity = $derived(page.route.id === '/(app)/me/activity');
	const navigation = $derived<NavigationItem[]>([
		{
			label: 'Listings',
			shortLabel: 'Listing',
			designIcon: 'listing',
			href: resolve('/(app)/listings'),
			icon: ShoppingBagIcon,
			current: page.route.id?.startsWith('/(app)/listings') ?? false
		},
		{
			label: 'Requests',
			shortLabel: 'Request',
			designIcon: 'request',
			href: resolve('/(app)/requests'),
			current: page.route.id?.startsWith('/(app)/requests') ?? false
		},
		{
			label: 'Messages',
			shortLabel: 'Chats',
			designIcon: 'chat',
			href: resolve('/(app)/conversations'),
			badge: unread.current.data?.messages,
			current: !!inMessages
		},
		{
			label: 'Account',
			shortLabel: 'My',
			designIcon: 'profile',
			href: resolve('/(app)/account'),
			current: page.route.id === '/(app)/account' || inActivity
		},
		...(session.status === 'authenticated' && session.user.role === 'ADMIN'
			? [
					{
						label: 'Reports',
						designIcon: 'profile' as const,
						href: resolve('/(app)/admin/reports'),
						icon: AlertIcon,
						current: page.route.id?.startsWith('/(app)/admin/reports') ?? false
					}
				]
			: [])
	]);
	const signIn = $derived(
		withAuthReturn(resolve('/(auth)/login'), page.url.pathname + page.url.search + page.url.hash)
	);

	$effect(() => {
		if (session.status === 'anonymous') {
			void goto(signIn, { replace: true });
		}
	});

	$effect(() => {
		if (!account) return;
		const conversations = [QUERY_ROOT, account, 'conversations'];
		const transactions = [QUERY_ROOT, account, 'transactions'];
		const activity = [QUERY_ROOT, account, 'activity'];
		const notifications = [QUERY_ROOT, account, 'notifications'];
		const counts = [QUERY_ROOT, account, 'unread-counts'];
		const reports = [QUERY_ROOT, account, 'reports'];
		const refresh = () => void client.invalidateQueries({ queryKey: [QUERY_ROOT, account] });
		return subscribeMarketplaceUpdates(
			untrack(() => resolve('/').replace(/\/$/, '') + '/ws'),
			(event) => {
				if (event.type === 'session.revoked' || event.type === 'account.updated') {
					void gateway.refreshSession();
					if (event.type === 'account.updated') refresh();
					return;
				}
				if ('conversationId' in event || event.type === 'unread.changed')
					void client.invalidateQueries({ queryKey: [...conversations, 'list'] });
				if ('conversationId' in event) {
					void client.invalidateQueries({
						queryKey: [...conversations, 'thread', event.conversationId]
					});
				}
				if (event.type === 'transaction.updated') {
					void client.invalidateQueries({ queryKey: [...transactions, event.transactionId] });
					void client.invalidateQueries({ queryKey: activity });
				}
				if (event.type === 'listing.updated') {
					void client.invalidateQueries({ queryKey: [QUERY_ROOT, account, 'listings'] });
					void client.invalidateQueries({
						queryKey: [QUERY_ROOT, account, 'listing', event.listingId]
					});
					void client.invalidateQueries({ queryKey: activity });
				}
				if (event.type === 'request.updated') {
					void client.invalidateQueries({ queryKey: [QUERY_ROOT, account, 'requests'] });
					void client.invalidateQueries({
						queryKey: [QUERY_ROOT, account, 'request', event.requestId]
					});
					void client.invalidateQueries({ queryKey: activity });
				}
				if (event.type === 'report.updated') void client.invalidateQueries({ queryKey: reports });
				if (event.type === 'notification.created' || event.type === 'unread.changed')
					void client.invalidateQueries({ queryKey: notifications });
				if (
					event.type === 'notification.created' ||
					event.type === 'unread.changed' ||
					event.type === 'message.created'
				)
					void client.invalidateQueries({ queryKey: counts });
			},
			refresh,
			() => void gateway.refreshSession()
		);
	});
</script>

<AppShell navigation={session.status === 'authenticated' ? navigation : []}>
	{#snippet actions()}
		{#if session.status === 'authenticated'}
			<Button
				href={resolve('/(app)/notifications')}
				variant="ghost"
				size="icon"
				class="relative"
				aria-current={page.route.id === '/(app)/notifications' ? 'page' : undefined}
				aria-label={unreadNotifications
					? 'Notifications, ' + unreadNotifications + ' unread'
					: 'Notifications'}
			>
				<Icon icon={BellIcon} class="size-5" />
				{#if unreadNotifications}
					<span
						class="absolute top-0 right-0 min-w-4 rounded-full bg-primary px-1 text-[10px] leading-4 text-primary-foreground"
						aria-hidden="true">{unreadNotifications > 99 ? '99+' : unreadNotifications}</span
					>
				{/if}
			</Button>
		{/if}
	{/snippet}
	{#if session.status === 'authenticated'}
		{@render children()}
	{:else}
		<div class="mx-auto max-w-lg">
			{#if session.status === 'uncertain'}
				<AuthCard
					title="Could not check your session"
					description={session.error.code === 'NETWORK'
						? session.error.message
						: 'Try again to check whether you are signed in.'}
				>
					<Button onclick={() => void gateway.refreshSession()}>Try again</Button>
				</AuthCard>
			{:else if session.status === 'checking'}
				<p role="status" class="py-8 text-sm text-muted-foreground">Checking your session…</p>
			{:else}
				<Button href={signIn}>Sign in to continue</Button>
			{/if}
		</div>
	{/if}
</AppShell>
