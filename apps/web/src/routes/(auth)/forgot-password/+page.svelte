<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { withAuthReturn } from '#lib/client/auth-paths.ts';
	import { emailError, invalidFields, normalizedEmail } from '#lib/client/auth-validation.ts';
	import { getPasswordResetCode } from '#lib/client/password-reset-code.ts';
	import AuthCard from '#lib/components/auth/auth-card.svelte';
	import AuthForm from '#lib/components/auth/auth-form.svelte';
	import AuthInput from '#lib/components/auth/auth-input.svelte';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { useGateway } from '#lib/gateway/context.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const gateway = useGateway();
	const resetCode = getPasswordResetCode();
	const next = $derived(page.url.searchParams.get('next'));

	async function submit(form: FormData) {
		const email = normalizedEmail(form);
		const invalid = invalidFields({ email: emailError(email) });
		if (invalid) return invalid;
		resetCode.receipt = null;
		const result = await request(email);
		if (result.ok && page.route.id === '/(auth)/forgot-password') {
			await goto(withAuthReturn(resolve('/(auth)/reset-password'), next), {
				state: { authEmail: email }
			});
		}
		return result;
	}

	/**
	 * With evaluation signup on, an evaluation account's code comes back to show on screen. Any
	 * other address (no evaluation account) takes the emailed code, as without evaluation signup.
	 */
	async function request(email: string) {
		if (!data.evaluationSignup) return gateway.requestPasswordReset({ email });
		const evaluation = await gateway.requestEvaluationPasswordReset({ email });
		if (evaluation.ok) resetCode.receipt = { ...evaluation.data, signInEmail: email };
		if (evaluation.ok || evaluation.error.code !== 'NOT_FOUND') return evaluation;
		return gateway.requestPasswordReset({ email });
	}
</script>

<svelte:head><title>Forgot password · Karketplace</title></svelte:head>

<AuthCard
	title="Reset your password"
	description={data.evaluationSignup
		? 'Enter the KAIST email you sign in with to get a reset code.'
		: 'Enter your KAIST email to request a reset code.'}
>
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
			<Button type="submit" class="w-full">{pending ? 'Sending…' : 'Send reset code'}</Button>
		{/snippet}
	</AuthForm>
	{#snippet footer()}
		<a
			href={withAuthReturn(resolve('/(auth)/login'), next)}
			class="font-medium underline-offset-4 hover:underline">Back to sign in</a
		>
	{/snippet}
</AuthCard>
