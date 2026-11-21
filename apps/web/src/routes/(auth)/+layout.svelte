<script lang="ts">
	import { page } from '$app/state';
	import AppShell from '#lib/components/app/app-shell.svelte';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();
</script>

{#if page.route.id === '/(auth)/login'}
	{@render children()}
{:else}
	<AppShell class="max-w-lg">
		{@render children()}
	</AppShell>
{/if}
