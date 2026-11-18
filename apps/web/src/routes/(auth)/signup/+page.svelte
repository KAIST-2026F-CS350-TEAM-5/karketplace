<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { VERIFICATION_RESEND_INTERVAL_SECONDS } from '@karketplace/contracts';
	import { withAuthReturn } from '#lib/client/auth-paths.ts';
	import {
		emailError,
		field,
		invalidFields,
		nameError,
		normalizedEmail,
		passwordError
	} from '#lib/client/auth-validation.ts';
	import AuthCard from '#lib/components/auth/auth-card.svelte';
	import AuthForm from '#lib/components/auth/auth-form.svelte';
	import AuthInput from '#lib/components/auth/auth-input.svelte';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { useGateway } from '#lib/gateway/context.ts';

	const gateway = useGateway();
	const next = $derived(page.url.searchParams.get('next'));

	async function submit(form: FormData) {
		const name = field(form, 'name').trim();
		const email = normalizedEmail(form);
		const password = field(form, 'password');
		const invalid = invalidFields({
			name: nameError(name),
			email: emailError(email),
			password: passwordError(password),
			confirmPassword:
				password === field(form, 'confirmPassword') ? undefined : 'Passwords do not match.'
		});
		if (invalid) return invalid;
		const result = await gateway.register({ name, email, password });
		if (result.ok && page.route.id === '/(auth)/signup') {
			await goto(withAuthReturn(resolve('/(auth)/verify-email'), next), {
				state: {
					authEmail: result.data.email,
					authResendAt: Date.now() + VERIFICATION_RESEND_INTERVAL_SECONDS * 1000
				}
			});
		}
		return result;
	}
</script>

<svelte:head><title>Create an account · Karketplace</title></svelte:head>

<AuthCard title="Create an account" description="Register with the email address you use at KAIST.">
	<AuthForm {submit}>
		{#snippet children({ errors, pending })}
			<AuthInput name="name" label="Display name" autocomplete="nickname" error={errors.name} />
			<AuthInput
				name="email"
				label="KAIST email"
				type="email"
				autocomplete="username"
				error={errors.email}
			/>
			<AuthInput
				name="password"
				label="Password"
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
				>{pending ? 'Creating account…' : 'Create account'}</Button
			>
		{/snippet}
	</AuthForm>
	{#snippet footer()}
		Already registered?
		<a
			href={withAuthReturn(resolve('/(auth)/login'), next)}
			class="font-medium underline-offset-4 hover:underline">Sign in</a
		>
	{/snippet}
</AuthCard>
