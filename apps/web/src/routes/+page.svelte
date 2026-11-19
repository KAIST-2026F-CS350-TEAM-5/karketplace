<script lang="ts">
	import { resolve } from '$app/paths';
	import AppShell from '#lib/components/app/app-shell.svelte';
	import PageHeader from '#lib/components/app/page-header.svelte';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { Badge } from '#lib/components/ui/badge/index.ts';
	import * as Card from '#lib/components/ui/card/index.ts';
	import { useGateway } from '#lib/gateway/context.ts';

	const gateway = useGateway();
</script>

<svelte:head>
	<title>Karketplace</title>
	<meta name="description" content="A marketplace for the KAIST community." />
</svelte:head>

<AppShell class="max-w-4xl">
	{#snippet actions()}
		{#if gateway.session.status === 'authenticated'}
			<Button href={resolve('/(app)/account')}>Your account</Button>
		{:else}
			<Button href={resolve('/(auth)/login')} variant="ghost">Sign in</Button>
		{/if}
	{/snippet}
	<PageHeader title="Karketplace" description="Buy, sell and give away everyday campus items." />
	<Card.Root id="about">
		<Card.Header>
			<div><Badge variant="secondary">KAIST community</Badge></div>
			<Card.Title><h2>A marketplace close to home</h2></Card.Title>
		</Card.Header>
		<Card.Content class="max-w-2xl leading-relaxed text-muted-foreground">
			<p>A place for KAIST students to sell, give away and find everyday things on campus.</p>
		</Card.Content>
		<Card.Footer>
			{#if gateway.session.status === 'authenticated'}
				<Button href={resolve('/(app)/listings')}>Browse listings</Button>
			{:else}
				<Button href={resolve('/(auth)/signup')}>Create an account</Button>
			{/if}
		</Card.Footer>
	</Card.Root>
</AppShell>
