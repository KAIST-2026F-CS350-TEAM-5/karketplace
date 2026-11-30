<script lang="ts">
	import { resolve } from '$app/paths';
	import StatePanel from '#lib/components/app/state-panel.svelte';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { useGateway } from '#lib/gateway/context.ts';
	import { AlertIcon } from '#lib/icons.ts';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();
	const gateway = useGateway();
	const session = $derived(gateway.session);
</script>

{#if session.status === 'authenticated' && session.user.role === 'ADMIN'}
	{@render children()}
{:else}
	<StatePanel
		icon={AlertIcon}
		title="Moderation is unavailable"
		description="Only administrators can access reports."
		role="alert"
	>
		<Button href={resolve('/(app)/listings')} variant="outline">Back to listings</Button>
	</StatePanel>
{/if}
