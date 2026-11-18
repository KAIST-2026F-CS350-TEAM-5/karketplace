<script lang="ts">
	import AppShell from '#lib/components/app/app-shell.svelte';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();
</script>

<AppShell class="max-w-lg">
	{@render children()}
</AppShell>
