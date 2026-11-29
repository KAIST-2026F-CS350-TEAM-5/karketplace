<script lang="ts">
	import { resolve } from '$app/paths';
	import DesignIcon from '#lib/components/app/design-icon.svelte';
	import FormAlert from '#lib/components/app/form-alert.svelte';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { useGateway } from '#lib/gateway/context.ts';

	const gateway = useGateway();
	const session = $derived(gateway.session);
	let pending = $state(false);
	let failure = $state('');

	async function signOut() {
		if (pending) return;
		pending = true;
		failure = '';
		try {
			const result = await gateway.logout();
			if (!result.ok) failure = result.error.message;
		} finally {
			pending = false;
		}
	}
</script>

<svelte:head><title>Your account · Karketplace</title></svelte:head>

{#if session.status === 'authenticated'}
	<div class="space-y-5">
		<h1 class="market-heading">Your account</h1>
		<div class="market-surface flex items-center gap-4 p-5">
			<DesignIcon name="avatar" />
			<dl class="min-w-0 wrap-anywhere">
				<dt class="sr-only">Display name</dt>
				<dd class="text-xl font-semibold">{session.user.displayName}</dd>
				<dt class="sr-only">KAIST email</dt>
				<dd class="text-sm text-muted-foreground">{session.user.email}</dd>
			</dl>
		</div>
		<a href={resolve('/(app)/me/activity')} class="market-profile-link w-fit">My activity</a>
		<a
			href={resolve('/(app)/users/[userId]', { userId: session.user.id })}
			class="market-profile-link w-fit">Public profile</a
		>
		{#if failure}<FormAlert>{failure}</FormAlert>{/if}
		<Button
			onclick={() => void signOut()}
			disabled={pending}
			variant="outline"
			size="lg"
			class="rounded-full"
		>
			{pending ? 'Signing out…' : 'Sign out'}
		</Button>
	</div>
{/if}
