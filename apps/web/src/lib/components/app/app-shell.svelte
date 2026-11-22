<script lang="ts">
	import { onMount, type Snippet } from 'svelte';
	import { page } from '$app/state';
	import { cn } from '#lib/utils.ts';
	import { MenuIcon } from '#lib/icons.ts';
	import { Button } from '#lib/components/ui/button/index.ts';
	import * as Sheet from '#lib/components/ui/sheet/index.ts';
	import Brand from './brand.svelte';
	import Icon from './icon.svelte';
	import MarketNavigation from './market-navigation.svelte';
	import type { NavigationItem } from './navigation';

	type Props = {
		children: Snippet;
		navigation?: readonly NavigationItem[];
		actions?: Snippet;
		class?: string;
	};
	let { children, navigation = [], actions, class: className }: Props = $props();
	let menuOpen = $state(false);
	const route = $derived(page.route.id ?? '');
	const compact = $derived(/\/(?:conversations|account)(?:\/|$)|\/(?:edit|new)$/.test(route));
	const focused = $derived(/\/(?:edit|new)$|\/(?:listings|requests|conversations)\/\[/.test(route));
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

<div
	class={navigation.length
		? ['market-shell', compact && 'market-shell--compact']
		: 'flex min-h-dvh flex-col'}
>
	<a
		href="#main"
		class="sr-only z-[60] rounded-md bg-primary px-3 py-2 text-primary-foreground focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
		>Skip to content</a
	>
	{#if navigation.length}<MarketNavigation items={navigation} />{/if}
	<header
		class={navigation.length
			? 'market-toolbar'
			: 'sticky top-0 z-30 bg-background/95 backdrop-blur'}
	>
		<div
			class={navigation.length
				? 'flex w-full items-center gap-3'
				: 'mx-auto flex min-h-16 max-w-6xl items-center gap-4 px-4 sm:px-6'}
		>
			<Brand />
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
			navigation.length
				? cn('market-main w-full outline-none', focused && 'pb-6')
				: 'mx-auto w-full max-w-6xl min-w-0 flex-1 px-4 pt-6 pb-12 outline-none sm:px-6 md:pt-10',
			className
		)}
	>
		{@render children()}
	</main>

	{#if navigation.length && !focused}<MarketNavigation items={navigation.slice(0, 4)} mobile />{/if}
</div>
