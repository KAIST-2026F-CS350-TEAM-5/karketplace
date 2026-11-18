<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { signedInDestination, withAuthReturn } from '#lib/client/auth-paths.ts';
	import {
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
	const session = $derived(gateway.session);
	const next = $derived(page.url.searchParams.get('next'));
	const verifyPath = $derived(withAuthReturn(resolve('/(auth)/verify-email'), next));
	let lastEmail = $state('');

	async function submit(form: FormData) {
		const email = normalizedEmail(form);
		const password = field(form, 'password');
		const invalid = invalidFields({
			email: emailError(email, false),
			password: passwordError(password, false)
		});
		if (invalid) return invalid;
		lastEmail = email;
		const result = await gateway.login({ email, password });
		if (result.ok && page.route.id === '/(auth)/login') {
			const destination = await signedInDestination(page.url.origin, next);
			// The destination is a resolved route in the protected route group.
			// eslint-disable-next-line svelte/no-navigation-without-resolve
			await goto(destination, { replace: true });
		}
		return result;
	}
</script>

<svelte:head><title>Sign in · Karketplace</title></svelte:head>

{#if session.status === 'authenticated'}
	<AuthCard title="You are signed in" description="Signed in as {session.user.displayName}.">
		<Button href={resolve('/(app)/account')} class="w-full">Go to your account</Button>
	</AuthCard>
{:else}
	<AuthCard title="Sign in" description="Use your KAIST email and password.">
		{#if page.state.authNotice === 'verified'}
			<FormAlert tone="success" class="mb-5">Your email is verified. Sign in to continue.</FormAlert
			>
		{:else if page.state.authNotice === 'reset'}
			<FormAlert tone="success" class="mb-5"
				>Your password was reset. Sign in with your new password.</FormAlert
			>
		{/if}
		<AuthForm {submit}>
			{#snippet feedback(error)}
				<FormAlert>
					{error.message}
					{#if error.code === 'UNVERIFIED'}
						<a
							href={verifyPath}
							class="ml-1 font-medium underline"
							onclick={(event) => {
								if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
								event.preventDefault();
								void goto(verifyPath, { state: { authEmail: lastEmail } });
							}}>Verify email</a
						>
					{/if}
				</FormAlert>
			{/snippet}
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
					name="password"
					label="Password"
					type="password"
					autocomplete="current-password"
					error={errors.password}
				/>
				<div class="text-right">
					<a
						href={withAuthReturn(resolve('/(auth)/forgot-password'), next)}
						class="text-sm underline-offset-4 hover:underline">Forgot password?</a
					>
				</div>
				<Button type="submit" class="w-full">{pending ? 'Signing in…' : 'Sign in'}</Button>
			{/snippet}
		</AuthForm>
		{#snippet footer()}
			New to Karketplace?
			<a
				href={withAuthReturn(resolve('/(auth)/signup'), next)}
				class="font-medium underline-offset-4 hover:underline">Create an account</a
			>
		{/snippet}
	</AuthCard>
{/if}
