<script lang="ts">
	import IconifyIcon from '@iconify/svelte/dist/OfflineIcon.svelte';
	import type { IconifyIcon as IconData } from '@iconify/svelte/dist/OfflineIcon.svelte';

	/**
	 * Renders bundled Iconify icon data (see `#lib/icons.ts`) with the offline renderer, so icons
	 * are present in server-rendered HTML and never fetched at runtime. Decorative by default;
	 * pass `label` for an icon that carries meaning on its own.
	 */
	type Props = { icon: IconData; class?: string; label?: string };
	let { icon, class: className = 'size-4', label }: Props = $props();
</script>

{#if label}
	<IconifyIcon {icon} class={className} aria-hidden={false} aria-label={label} />
{:else}
	<IconifyIcon {icon} class={className} />
{/if}
