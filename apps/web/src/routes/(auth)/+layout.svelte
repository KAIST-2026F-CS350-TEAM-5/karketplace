<script lang="ts">
	import { page } from '$app/state';
	import {
		setSignupVerification,
		type SignupVerification
	} from '#lib/client/signup-verification.ts';
	import AuthFrame from '#lib/components/auth/auth-frame.svelte';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();
	const verification = $state<SignupVerification>({ receipt: null });
	setSignupVerification(verification);
</script>

<AuthFrame signIn={page.route.id === '/(auth)/login'}>
	{@render children()}
</AuthFrame>
