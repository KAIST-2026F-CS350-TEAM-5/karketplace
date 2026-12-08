<script lang="ts">
	import { page } from '$app/state';
	import { setPasswordResetCode, type PasswordResetCode } from '#lib/client/password-reset-code.ts';
	import {
		setSignupVerification,
		type SignupVerification
	} from '#lib/client/signup-verification.ts';
	import AuthFrame from '#lib/components/auth/auth-frame.svelte';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();
	const verification = $state<SignupVerification>({ receipt: null });
	setSignupVerification(verification);
	const resetCode = $state<PasswordResetCode>({ receipt: null });
	setPasswordResetCode(resetCode);
</script>

<AuthFrame signIn={page.route.id === '/(auth)/login'}>
	{@render children()}
</AuthFrame>
