<script lang="ts">
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import {
		VERIFICATION_CODE_LENGTH,
		VERIFICATION_RESEND_INTERVAL_SECONDS
	} from '@karketplace/contracts';
	import { withAuthReturn } from '#lib/client/auth-paths.ts';
	import {
		codeError,
		emailError,
		field,
		invalidFields,
		normalizedEmail
	} from '#lib/client/auth-validation.ts';
	import FormAlert from '#lib/components/app/form-alert.svelte';
	import AuthCard from '#lib/components/auth/auth-card.svelte';
	import AuthForm from '#lib/components/auth/auth-form.svelte';
	import AuthInput from '#lib/components/auth/auth-input.svelte';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { useGateway } from '#lib/gateway/context.ts';

	const gateway = useGateway();
	const next = $derived(page.url.searchParams.get('next'));
	let resendAt = $state(0);
	let now = $state(0);
	let sent = $state(false);
	const cooldown = $derived(Math.max(0, Math.ceil((resendAt - now) / 1000)));

	onMount(() => {
		now = Date.now();
		resendAt = page.state.authResendAt ?? 0;
		const timer = setInterval(() => {
			now = Date.now();
		}, 1000);
		return () => clearInterval(timer);
	});

	function startCooldown(seconds: number) {
		now = Date.now();
		resendAt = now + seconds * 1000;
	}

	async function submit(form: FormData) {
		const email = normalizedEmail(form);
		const code = field(form, 'code').trim();
		const resending = field(form, 'intent') === 'resend';
		sent = false;
		const invalid = invalidFields({
			email: emailError(email),
			code: resending ? undefined : codeError(code)
		});
		if (invalid) return invalid;
		if (resending) {
			const result = await gateway.resendVerification({ email });
			if (result.ok) {
				startCooldown(result.data.retryAfter || VERIFICATION_RESEND_INTERVAL_SECONDS);
				sent = true;
			} else if (result.error.retryAfter) startCooldown(result.error.retryAfter);
			return result;
		}
		const result = await gateway.verifyEmail({ email, code });
		if (result.ok && page.route.id === '/(auth)/verify-email') {
			await goto(withAuthReturn(resolve('/(auth)/login'), next), {
				replace: true,
				state: { authEmail: email, authNotice: 'verified' }
			});
		}
		return result;
	}
</script>

<svelte:head><title>Verify your email · Karketplace</title></svelte:head>

<AuthCard
	title="Check your KAIST email"
	description="Enter the 6-digit code we sent to your inbox."
>
	{#if sent}<FormAlert tone="success" class="mb-5">A new code is on its way.</FormAlert>{/if}
	<AuthForm {submit}>
		{#snippet children({ errors, pending })}
			<AuthInput
				name="email"
				label="KAIST email"
				type="email"
				autocomplete="username"
				value={page.state.authEmail}
				error={errors.email}
			/>
			<AuthInput
				name="code"
				label="Verification code"
				inputmode="numeric"
				autocomplete="one-time-code"
				maxlength={VERIFICATION_CODE_LENGTH}
				error={errors.code}
			/>
			<Button type="submit" class="w-full">{pending ? 'Please wait…' : 'Verify email'}</Button>
			<div class="flex flex-wrap items-center justify-between gap-2 text-sm">
				<span class="text-muted-foreground">Didn't get it?</span>
				<Button type="submit" name="intent" value="resend" variant="ghost" disabled={cooldown > 0}>
					{cooldown > 0 ? `Resend in ${cooldown}s` : 'Send a new code'}
				</Button>
			</div>
		{/snippet}
	</AuthForm>
	{#snippet footer()}
		<a
			href={withAuthReturn(resolve('/(auth)/login'), next)}
			class="font-medium underline-offset-4 hover:underline">Back to sign in</a
		>
	{/snippet}
</AuthCard>
