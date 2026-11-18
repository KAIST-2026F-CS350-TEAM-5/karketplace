<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { withAuthReturn } from '#lib/client/auth-paths.ts';
	import AppShell from '#lib/components/app/app-shell.svelte';
	import AuthCard from '#lib/components/auth/auth-card.svelte';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { useGateway } from '#lib/gateway/context.ts';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();
	const gateway = useGateway();
	const session = $derived(gateway.session);
	const signIn = $derived(
		withAuthReturn(resolve('/(auth)/login'), page.url.pathname + page.url.search + page.url.hash)
	);

	$effect(() => {
		if (session.status === 'anonymous') {
			void goto(signIn, { replace: true });
		}
	});
</script>

<AppShell>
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
