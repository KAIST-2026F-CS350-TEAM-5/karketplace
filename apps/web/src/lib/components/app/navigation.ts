import type { ResolvedPathname } from '$app/types';
import type { ComponentProps } from 'svelte';
import type Icon from './icon.svelte';

export type NavigationItem = {
	/** Parent routes resolve links and decide which items the user can see. */
	href: ResolvedPathname;
	label: string;
	icon?: ComponentProps<typeof Icon>['icon'];
	current?: boolean;
	badge?: number;
};
