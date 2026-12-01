<script lang="ts" module>
	import type { ResolvedPathname } from '$app/types';
	import type { DesignIconName } from './design-icon.svelte';

	export type MarketDestination = {
		href: ResolvedPathname;
		label: string;
		shortLabel?: string;
		designIcon?: DesignIconName;
		badge?: number;
		current?: boolean;
	};
</script>

<script lang="ts">
	import DesignIcon from './design-icon.svelte';

	let { items, mobile = false }: { items: readonly MarketDestination[]; mobile?: boolean } =
		$props();
</script>

<nav aria-label={mobile ? 'Quick' : 'Primary'} class={mobile ? 'market-dock' : 'market-rail'}>
	{#each items as item (item.href)}
		<a
			href={item.href}
			class="market-nav-link"
			aria-label={item.badge ? item.label + ', ' + item.badge + ' unread' : item.label}
			aria-current={item.current ? 'page' : undefined}
		>
			{#if item.designIcon}<DesignIcon name={item.designIcon} active={item.current} />{/if}
			<span class="market-nav-label wrap-anywhere"
				>{mobile ? (item.shortLabel ?? item.label) : item.label}</span
			>
			{#if item.badge}
				<span
					class="market-nav-badge min-w-4 rounded-full bg-background px-1 text-xs font-semibold text-primary"
					aria-hidden="true">{item.badge}</span
				>
			{/if}
		</a>
	{/each}
</nav>
