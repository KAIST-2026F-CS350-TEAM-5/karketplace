<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { withAuthReturn } from '#lib/client/auth-paths.ts';
	import { emailError, invalidFields, normalizedEmail } from '#lib/client/auth-validation.ts';
	import AuthCard from '#lib/components/auth/auth-card.svelte';
	import AuthForm from '#lib/components/auth/auth-form.svelte';
	import AuthInput from '#lib/components/auth/auth-input.svelte';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { useGateway } from '#lib/gateway/context.ts';

	const gateway = useGateway();
	const next = $derived(page.url.searchParams.get('next'));

	async function submit(form: FormData) {
		const email = normalizedEmail(form);
		const invalid = invalidFields({ email: emailError(email) });
		if (invalid) return invalid;
		const result = await gateway.requestPasswordReset({ email });
		if (result.ok && page.route.id === '/(auth)/forgot-password') {
			await goto(withAuthReturn(resolve('/(auth)/reset-password'), next), {
				state: { authEmail: email }
			});
		}
		return result;
	}
</script>

<svelte:head><title>Forgot password · Karketplace</title></svelte:head>

<AuthCard title="Reset your password" description="Enter your KAIST email to request a reset code.">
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
