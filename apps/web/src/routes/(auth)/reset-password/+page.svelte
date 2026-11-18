<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { VERIFICATION_CODE_LENGTH } from '@karketplace/contracts';
	import { withAuthReturn } from '#lib/client/auth-paths.ts';
	import {
		codeError,
		emailError,
		field,
		invalidFields,
		normalizedEmail,
		passwordError
	} from '#lib/client/auth-validation.ts';
	import FormAlert from '#lib/components/app/form-alert.svelte';
	import AuthCard from '#lib/components/auth/auth-card.svelte';
	import AuthForm from '#lib/components/auth/auth-form.svelte';
	import AuthInput from '#lib/components/auth/auth-input.svelte';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { useGateway } from '#lib/gateway/context.ts';

	const gateway = useGateway();
	const next = $derived(page.url.searchParams.get('next'));

	async function submit(form: FormData) {
		const email = normalizedEmail(form);
		const code = field(form, 'code').trim();
		const password = field(form, 'password');
		const invalid = invalidFields({
			email: emailError(email),
			code: codeError(code),
			password: passwordError(password),
			confirmPassword:
				password === field(form, 'confirmPassword') ? undefined : 'Passwords do not match.'
		});
		if (invalid) return invalid;
		const result = await gateway.resetPassword({ email, code, password });
		if (result.ok && page.route.id === '/(auth)/reset-password') {
			await goto(withAuthReturn(resolve('/(auth)/login'), next), {
				replace: true,
				state: { authEmail: email, authNotice: 'reset' }
			});
		}
		return result;
	}
</script>

<svelte:head><title>Choose a new password · Karketplace</title></svelte:head>

<AuthCard title="Choose a new password">
	{#if page.state.authEmail}
		<FormAlert tone="info" class="mb-5"
			>If an account exists for that address, a reset code is on its way.</FormAlert
		>
	{/if}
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
				label="Reset code"
				inputmode="numeric"
				autocomplete="one-time-code"
				maxlength={VERIFICATION_CODE_LENGTH}
				error={errors.code}
			/>
			<AuthInput
				name="password"
				label="New password"
				type="password"
				autocomplete="new-password"
				description="Use at least 8 characters."
				error={errors.password}
			/>
			<AuthInput
				name="confirmPassword"
				label="Confirm password"
				type="password"
				autocomplete="new-password"
				error={errors.confirmPassword}
			/>
			<Button type="submit" class="w-full"
				>{pending ? 'Updating password…' : 'Reset password'}</Button
			>
		{/snippet}
	</AuthForm>
	{#snippet footer()}
		<a
			href={withAuthReturn(resolve('/(auth)/forgot-password'), next)}
			class="font-medium underline-offset-4 hover:underline">Request a new code</a
		>
	{/snippet}
</AuthCard>
