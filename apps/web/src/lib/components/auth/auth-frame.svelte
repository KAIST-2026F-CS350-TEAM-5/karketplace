<script lang="ts">
	import { asset, resolve } from '$app/paths';
	import type { Snippet } from 'svelte';
	import Icon from '#lib/components/app/icon.svelte';
	import { ChevronLeftIcon } from '#lib/icons.ts';

	let { children, signIn = false }: { children: Snippet; signIn?: boolean } = $props();
</script>

<main
	class="flex min-h-dvh flex-col justify-center gap-[1.375rem] px-[1.625rem] py-10 md:grid md:grid-cols-2 md:gap-0 md:p-0"
>
	{#if !signIn}
		<header
			class="relative mx-auto flex w-full max-w-[21.8125rem] items-center justify-center gap-2 pb-4 text-primary md:hidden"
		>
			<a
				href={resolve('/(auth)/login')}
				class="absolute inset-s-0 flex size-10 items-center justify-center rounded-full"
				aria-label="Back to sign in"
			>
				<Icon icon={ChevronLeftIcon} class="size-6" />
			</a>
			<img src={asset('karketplace-logo.png')} alt="" class="size-6 rounded-md" />
			<span class="text-xl font-bold">Karketplace</span>
		</header>
	{/if}
	<div
		class={[
			'min-w-0 flex-col items-center gap-[1.1875rem] text-brand md:flex md:justify-center md:gap-[0.8125rem] md:bg-brand md:px-6 md:text-white',
			signIn ? 'flex' : 'hidden'
		]}
	>
		<img
			src={asset('karketplace-logo.png')}
			alt=""
			class="size-[4.375rem] rounded-[1.25rem] md:size-[5.375rem]"
		/>
		<p class="text-[2rem] leading-tight font-bold md:text-[2.5rem]">Karketplace</p>
	</div>
	<div class="flex min-w-0 items-center justify-center md:px-8 md:py-10">
		<div
			class={[
				'w-full max-w-[21.8125rem] md:max-w-[27.875rem]',
				signIn ? 'auth-sign-in' : 'auth-flow'
			]}
		>
			{@render children()}
		</div>
	</div>
</main>
