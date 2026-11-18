<script lang="ts">
	import AuthCard from '#lib/components/auth/auth-card.svelte';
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
	<div class="mx-auto max-w-lg">
		<AuthCard title="Your account">
			<div class="space-y-5">
				{#if failure}<FormAlert>{failure}</FormAlert>{/if}
				<dl class="grid gap-3 break-words">
					<div>
						<dt class="text-sm text-muted-foreground">Display name</dt>
						<dd>{session.user.displayName}</dd>
					</div>
					<div>
						<dt class="text-sm text-muted-foreground">KAIST email</dt>
						<dd>{session.user.email}</dd>
					</div>
				</dl>
				<Button onclick={() => void signOut()} disabled={pending} variant="secondary">
					{pending ? 'Signing out…' : 'Sign out'}
				</Button>
			</div>
		</AuthCard>
	</div>
{/if}
