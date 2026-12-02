<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import {
		VERIFICATION_CODE_LENGTH,
		VERIFICATION_CODE_TTL_SECONDS,
		VERIFICATION_RESEND_INTERVAL_SECONDS,
		type EvaluationRegistration
	} from '@karketplace/contracts';
	import { withAuthReturn } from '#lib/client/auth-paths.ts';
	import {
		codeError,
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
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	let evaluation = $state<EvaluationRegistration | null>(null);
	const gateway = useGateway();
	const next = $derived(page.url.searchParams.get('next'));

	async function submit(form: FormData) {
		const name = field(form, 'name').trim();
		const email = normalizedEmail(form);
		const password = field(form, 'password');
		const invalid = invalidFields({
			name: nameError(name),
			email: data.evaluationSignup ? undefined : emailError(email),
			password: passwordError(password),
			confirmPassword:
				password === field(form, 'confirmPassword') ? undefined : 'Passwords do not match.'
		});
		if (invalid) return invalid;
		if (data.evaluationSignup) {
			const result = await gateway.registerEvaluation({ name, password });
			if (result.ok) evaluation = result.data;
			return result;
		}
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

	async function verifyEvaluation(account: EvaluationRegistration, form: FormData) {
		const code = field(form, 'code').trim();
		const invalid = invalidFields({ code: codeError(code) });
		if (invalid) return invalid;
		const result = await gateway.verifyEmail({ email: account.email, code });
		if (result.ok && page.route.id === '/(auth)/signup') {
			await goto(withAuthReturn(resolve('/(auth)/login'), next), {
				replace: true,
				state: { authEmail: account.email, authNotice: 'verified' }
			});
		}
		return result;
	}
</script>

<svelte:head><title>Create an account · Karketplace</title></svelte:head>

{#if evaluation}
	{@const account = evaluation}
	<AuthCard
		title="Verify your evaluation account"
		description={`Enter the code below within ${VERIFICATION_CODE_TTL_SECONDS / 60} minutes.`}
	>
		<div class="mb-5 space-y-1 rounded-xl border border-border bg-muted px-4 py-3 text-sm">
			<p class="text-muted-foreground">Sign-in address</p>
			<p class="font-medium break-all" data-testid="evaluation-address">{account.email}</p>
			<p class="pt-2 text-muted-foreground">Verification code</p>
			<output
				class="font-mono text-2xl font-semibold tracking-widest"
				aria-label="Verification code">{account.verificationCode}</output
			>
		</div>
		<AuthForm submit={(form) => verifyEvaluation(account, form)}>
			{#snippet children({ errors, pending })}
				<AuthInput
					name="code"
					label="Enter verification code"
					inputmode="numeric"
					autocomplete="one-time-code"
					maxlength={VERIFICATION_CODE_LENGTH}
					error={errors.code}
				/>
				<Button type="submit" class="w-full" disabled={pending}
					>{pending ? 'Verifying…' : 'Verify account'}</Button
				>
			{/snippet}
		</AuthForm>
		{#snippet footer()}
			<button
				type="button"
				class="font-medium underline-offset-4 hover:underline"
				onclick={() => (evaluation = null)}>Start over</button
			>
		{/snippet}
	</AuthCard>
{:else}
	<AuthCard
		title={data.evaluationSignup ? 'Create an evaluation account' : 'Create an account'}
		description={data.evaluationSignup
			? 'We’ll assign a sign-in address and show your verification code on the next screen.'
			: 'Register with the email address you use at KAIST.'}
	>
		<AuthForm {submit}>
			{#snippet children({ errors, pending })}
				<AuthInput name="name" label="Display name" autocomplete="nickname" error={errors.name} />
				{#if !data.evaluationSignup}
					<AuthInput
						name="email"
						label="KAIST email"
						type="email"
						autocomplete="username"
						error={errors.email}
					/>
				{/if}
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
{/if}
