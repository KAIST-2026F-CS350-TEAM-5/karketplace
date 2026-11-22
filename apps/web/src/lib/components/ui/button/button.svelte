<script lang="ts" module>
	import type { ResolvedPathname } from '$app/types';
	import { type VariantProps, tv } from 'tailwind-variants';
	import { cn, type WithElementRef } from '#lib/utils.js';
	import type { HTMLAnchorAttributes, HTMLButtonAttributes } from 'svelte/elements';

	export const buttonVariants = tv({
		base: "focus-visible:border-ring focus-visible:ring-ring/50 aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 aria-invalid:border-destructive dark:aria-invalid:border-destructive/50 rounded-lg border border-transparent bg-clip-padding text-base font-semibold focus-visible:ring-[3px] aria-invalid:ring-[3px] active:not-aria-[haspopup]:translate-y-px [&_svg:not([class*='size-'])]:size-4 group/button inline-flex shrink-0 items-center justify-center whitespace-nowrap transition-all outline-none select-none disabled:pointer-events-none disabled:bg-muted disabled:text-disabled-foreground aria-disabled:pointer-events-none aria-disabled:bg-muted aria-disabled:text-disabled-foreground [&_svg]:pointer-events-none [&_svg]:shrink-0",
		variants: {
			variant: {
				default: 'bg-primary text-primary-foreground hover:bg-ink-2',
				outline: 'bg-muted text-foreground hover:bg-accent aria-expanded:bg-accent',
				secondary:
					'bg-secondary-action text-secondary-action-foreground hover:bg-[color-mix(in_oklch,var(--secondary-action),var(--secondary-action-foreground)_8%)] aria-expanded:bg-secondary-action',
				ghost:
					'hover:bg-muted hover:text-foreground dark:hover:bg-muted/50 aria-expanded:bg-muted aria-expanded:text-foreground',
				destructive:
					'bg-danger-soft text-destructive hover:bg-[color-mix(in_oklch,var(--danger-soft),var(--destructive)_10%)] focus-visible:ring-destructive/30',
				link: 'text-link underline-offset-4 hover:underline'
			},
			size: {
				default:
					'h-9 gap-1.5 px-3 has-data-[icon=inline-end]:pr-2.5 has-data-[icon=inline-start]:pl-2.5',
				xs: "h-6 gap-1 px-2.5 text-xs has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2 [&_svg:not([class*='size-'])]:size-3",
				sm: 'h-8 gap-1 rounded-md px-3 text-sm has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2',
				lg: 'h-10 gap-1.5 rounded-2xl px-4 has-data-[icon=inline-end]:pr-3 has-data-[icon=inline-start]:pl-3',
				icon: 'size-9',
				'icon-xs': "size-6 [&_svg:not([class*='size-'])]:size-3",
				'icon-sm': 'size-8',
				'icon-lg': 'size-10'
			}
		},
		defaultVariants: {
			variant: 'default',
			size: 'default'
		}
	});

	export type ButtonVariant = VariantProps<typeof buttonVariants>['variant'];
	export type ButtonSize = VariantProps<typeof buttonVariants>['size'];

	// Links take paths built with resolve() from $app/paths (svelte/no-navigation-without-resolve).
	export type ButtonProps = WithElementRef<HTMLButtonAttributes> &
		WithElementRef<Omit<HTMLAnchorAttributes, 'href'>> & {
			href?: ResolvedPathname;
			variant?: ButtonVariant;
			size?: ButtonSize;
		};
</script>

<script lang="ts">
	import { onMount } from 'svelte';

	let {
		class: className,
		variant = 'default',
		size = 'default',
		ref = $bindable(null),
		href = undefined,
		type = 'button',
		disabled,
		children,
		...restProps
	}: ButtonProps = $props();

	// A visible SSR button must not discard a click before its JS callback is attached.
	let mounted = $state(false);
	onMount(() => {
		mounted = true;
	});
</script>

{#if href}
	<a
		bind:this={ref}
		data-slot="button"
		class={cn(buttonVariants({ variant, size }), className)}
		href={disabled ? undefined : href}
		aria-disabled={disabled}
		role={disabled ? 'link' : undefined}
		tabindex={disabled ? -1 : undefined}
		{...restProps}
		onclickcapture={(event) => {
			if (disabled) {
				event.preventDefault();
				event.stopImmediatePropagation();
			}
		}}
	>
		{@render children?.()}
	</a>
{:else}
	<button
		bind:this={ref}
		data-slot="button"
		class={cn(buttonVariants({ variant, size }), className)}
		{type}
		disabled={disabled || (!mounted && !!restProps.onclick)}
		{...restProps}
	>
		{@render children?.()}
	</button>
{/if}
