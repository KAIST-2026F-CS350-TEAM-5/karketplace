import type { ComponentProps } from 'svelte';
import type Icon from './icon.svelte';
import type { MarketDestination } from './market-navigation.svelte';

export type NavigationItem = MarketDestination & {
	icon?: ComponentProps<typeof Icon>['icon'];
};
