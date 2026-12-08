<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { isEvaluationEmail } from '@karketplace/contracts';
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
	const evaluationAddress = $derived(isEvaluationEmail(page.state.authEmail ?? ''));
	const verifyPath = $derived(withAuthReturn(resolve('/(auth)/verify-email'), next));
	const inputClass =
		'h-[2.9375rem] rounded-lg border-field-border bg-background px-3.5 text-[0.9375rem] md:text-[0.9375rem]';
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
	<h1
		class="sr-only md:not-sr-only md:mb-[1.875rem] md:text-[2rem] md:leading-tight md:font-bold md:tracking-normal"
	>
		Sign in
	</h1>
	{#if page.state.authNotice === 'verified' || page.state.authNotice === 'evaluationVerified'}
		<FormAlert tone="success" class="mb-5"
			>{page.state.authNotice === 'evaluationVerified' || evaluationAddress
				? 'Your account is ready.'
				: 'Your email is verified.'}
			Sign in to continue.</FormAlert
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
					{#if isEvaluationEmail(lastEmail)}
						<a
							href={withAuthReturn(resolve('/(auth)/signup'), next)}
							class="ml-1 font-medium underline">Start a new evaluation signup</a
						>
					{:else}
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
				{/if}
			</FormAlert>
		{/snippet}
		{#snippet children({ errors, pending })}
			<div class="grid gap-[0.8125rem]">
				<AuthInput
					name="email"
					label={evaluationAddress ? 'Sign-in address' : 'KAIST email'}
					hideLabel
					placeholder="Email"
					type="email"
					autocomplete="username"
					value={page.state.authEmail}
					error={errors.email}
					class={inputClass}
				/>
				<AuthInput
					name="password"
					label="Password"
					hideLabel
					placeholder="Password"
					type="password"
					autocomplete="current-password"
					error={errors.password}
					class={inputClass}
				/>
				<Button
					type="submit"
					size="lg"
					class="mt-3 h-[3.375rem] w-full rounded-full border-0 bg-brand text-2xl hover:bg-primary"
				>
					{pending ? 'Signing in…' : 'Sign in'}
				</Button>
			</div>
		{/snippet}
	</AuthForm>
	<div class="mt-[1.375rem] flex flex-wrap items-center justify-between gap-x-2 gap-y-2">
		<p>
			Don’t have an account?
			<a
				href={withAuthReturn(resolve('/(auth)/signup'), next)}
				class="ml-1.5 font-semibold text-link underline-offset-4 hover:underline">Sign up</a
			>
		</p>
		<a
			href={withAuthReturn(resolve('/(auth)/forgot-password'), next)}
			class="inline-flex min-h-6 items-center text-xs font-medium text-link underline-offset-4 hover:underline sm:text-sm"
			>Forgot password?</a
		>
	</div>
{/if}
