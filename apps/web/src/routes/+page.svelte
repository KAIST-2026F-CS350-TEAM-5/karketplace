<script lang="ts">
	import { asset, resolve } from '$app/paths';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { useGateway } from '#lib/gateway/context.ts';

	const gateway = useGateway();
</script>

<svelte:head>
	<title>Karketplace</title>
	<meta name="description" content="A marketplace for the KAIST community." />
</svelte:head>

<main
	class="flex min-h-dvh flex-col items-center justify-center gap-8 bg-brand px-5 py-12 text-white"
>
	<div class="flex flex-col items-center gap-3">
		<img src={asset('karketplace-logo.png')} alt="" class="size-[5.375rem] rounded-[1.25rem]" />
		<h1 class="text-[2.5rem] leading-tight font-bold tracking-normal">Karketplace</h1>
		<div class="max-w-md space-y-2 text-center leading-relaxed">
			<p>
				Browse listings, sell or give away items, or post a request. Use chat to arrange a meetup,
				then record the completed exchange and leave a review.
			</p>
			<p>Payments and item handovers happen outside Karketplace.</p>
		</div>
	</div>
	<nav aria-label="Account" class="flex flex-wrap justify-center gap-2">
		{#if gateway.session.status === 'authenticated'}
			<Button href={resolve('/(app)/account')} variant="outline" class="rounded-full"
				>Your account</Button
			>
			<Button href={resolve('/(app)/listings')} variant="outline" class="rounded-full"
				>Browse listings</Button
			>
		{:else}
			<Button href={resolve('/(auth)/login')} variant="outline" class="rounded-full">Sign in</Button
			>
			<Button
				href={resolve('/(auth)/signup')}
				class="rounded-full border-white bg-brand hover:bg-primary">Create an account</Button
			>
		{/if}
	</nav>
</main>
