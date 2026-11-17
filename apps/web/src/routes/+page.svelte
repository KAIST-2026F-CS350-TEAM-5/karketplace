<script lang="ts">
	import { resolve } from '$app/paths';
	import AppShell from '#lib/components/app/app-shell.svelte';
	import PageHeader from '#lib/components/app/page-header.svelte';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { Badge } from '#lib/components/ui/badge/index.ts';
	import * as Card from '#lib/components/ui/card/index.ts';
</script>

<svelte:head>
	<title>Karketplace</title>
	<meta name="description" content="A marketplace for the KAIST community." />
</svelte:head>

<AppShell class="max-w-4xl">
	{#snippet actions()}
		<Button href={resolve('/#about')} variant="ghost">About</Button>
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
	</Card.Root>
</AppShell>
