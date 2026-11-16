<script lang="ts">
	import { onMount, type Snippet } from 'svelte';
	import { cn } from '#lib/utils.ts';
	import { MenuIcon } from '#lib/icons.ts';
	import { Button } from '#lib/components/ui/button/index.ts';
	import * as Sheet from '#lib/components/ui/sheet/index.ts';
	import Brand from './brand.svelte';
	import Icon from './icon.svelte';
	import type { NavigationItem } from './navigation';

	type Props = {
		children: Snippet;
		navigation?: readonly NavigationItem[];
		actions?: Snippet;
		class?: string;
	};
	let { children, navigation = [], actions, class: className }: Props = $props();
	let menuOpen = $state(false);
	// Release the mobile modal's focus and scroll lock after a desktop resize.
	onMount(() => {
		const desktop = window.matchMedia('(min-width: 48rem)');
		const closeOnDesktop = () => {
			if (desktop.matches) menuOpen = false;
		};
		desktop.addEventListener('change', closeOnDesktop);
		return () => desktop.removeEventListener('change', closeOnDesktop);
	});
</script>

<div class="flex min-h-dvh flex-col">
	<a
		href="#main"
		class="sr-only z-[60] rounded-md bg-primary px-3 py-2 text-primary-foreground focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
		>Skip to content</a
	>
	<header class="sticky top-0 z-30 bg-background/95 backdrop-blur">
		<div class="mx-auto flex min-h-16 max-w-6xl items-center gap-4 px-4 sm:px-6">
			<Brand />
			{#if navigation.length}
				<nav aria-label="Primary" class="ml-4 hidden min-w-0 flex-1 flex-wrap gap-1 md:flex">
					{#each navigation as item (item.href)}
						<a
							href={item.href}
							aria-current={item.current ? 'page' : undefined}
							class="flex min-h-10 items-center gap-2 rounded-lg px-3 py-2 text-sm text-muted-foreground hover:bg-muted hover:text-foreground aria-[current=page]:bg-muted aria-[current=page]:text-foreground"
						>
							{#if item.icon}<Icon icon={item.icon} />{/if}
							<span class="break-words">{item.label}</span>
							{#if item.badge}<span class="text-xs">{item.badge}</span>{/if}
						</a>
					{/each}
				</nav>
			{/if}
			<div class="ml-auto flex shrink-0 items-center gap-2">
				{#if actions}{@render actions()}{/if}
				{#if navigation.length}
					<Sheet.Root bind:open={menuOpen}>
						<Sheet.Trigger>
							{#snippet child({ props })}
								<Button
									{...props}
									variant="ghost"
									size="icon"
									class="md:hidden"
									aria-label="Open menu"><Icon icon={MenuIcon} class="size-5" /></Button
								>
							{/snippet}
						</Sheet.Trigger>
						<Sheet.Content side="right" class="w-80 max-w-[calc(100vw-1rem)] overflow-y-auto p-0">
							<Sheet.Header class="pr-14">
								<Sheet.Title>Menu</Sheet.Title>
								<Sheet.Description>Browse Karketplace.</Sheet.Description>
							</Sheet.Header>
							<nav aria-label="Menu links" class="flex flex-col gap-1 px-3 pb-6">
								{#each navigation as item (item.href)}
									<a
										href={item.href}
										aria-current={item.current ? 'page' : undefined}
										onclick={() => (menuOpen = false)}
										class="flex min-h-12 items-center gap-3 rounded-lg px-3 py-2.5 text-sm hover:bg-muted aria-[current=page]:bg-muted"
									>
										{#if item.icon}<Icon icon={item.icon} />{/if}
										<span class="min-w-0 break-words">{item.label}</span>
										{#if item.badge}<span class="ml-auto text-xs">{item.badge}</span>{/if}
									</a>
								{/each}
							</nav>
						</Sheet.Content>
					</Sheet.Root>
				{/if}
			</div>
		</div>
	</header>

	<main
		id="main"
		tabindex="-1"
		class={cn(
			'mx-auto w-full max-w-6xl min-w-0 flex-1 px-4 pt-6 pb-12 outline-none sm:px-6 md:pt-10',
			navigation.length && 'pb-[calc(6rem+env(safe-area-inset-bottom))] md:pb-12',
			className
		)}
	>
		{@render children()}
	</main>

	{#if navigation.length}
		<nav
			aria-label="Quick"
			class="fixed inset-x-0 bottom-0 z-30 grid bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden"
			style:grid-template-columns="repeat({Math.min(navigation.length, 4)}, minmax(0, 1fr))"
		>
			{#each navigation.slice(0, 4) as item (item.href)}
				<a
					href={item.href}
					aria-current={item.current ? 'page' : undefined}
					class="flex min-h-16 min-w-0 flex-col items-center justify-center gap-1 px-1 py-2 text-center text-xs text-muted-foreground aria-[current=page]:text-foreground"
				>
					{#if item.icon}<Icon icon={item.icon} class="size-5" />{/if}
					<span class="w-full break-words">{item.label}</span>
					{#if item.badge}<span class="sr-only">{item.badge} unread</span>{/if}
				</a>
			{/each}
		</nav>
	{/if}
</div>
