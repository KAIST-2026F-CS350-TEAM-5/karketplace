<script lang="ts">
	import { page } from '$app/state';
	import AuthFrame from '#lib/components/auth/auth-frame.svelte';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();
</script>

<AuthFrame signIn={page.route.id === '/(auth)/login'}>
	{@render children()}
</AuthFrame>
