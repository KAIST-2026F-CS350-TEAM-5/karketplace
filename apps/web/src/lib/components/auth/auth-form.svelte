<script lang="ts">
	import { onMount, tick, type Snippet } from 'svelte';
	import type { GatewayError, Result } from '@karketplace/contracts';
	import FormAlert from '#lib/components/app/form-alert.svelte';

	let {
		submit,
		children,
		feedback
	}: {
		submit: (values: FormData) => Promise<Result<unknown>>;
		children: Snippet<[{ errors: Record<string, string>; pending: boolean }]>;
		feedback?: Snippet<[GatewayError]>;
	} = $props();

	let ready = $state(false);
	let pending = $state(false);
	let failure = $state.raw<GatewayError | null>(null);
	onMount(() => {
		ready = true;
	});

	async function handleSubmit(event: SubmitEvent & { currentTarget: HTMLFormElement }) {
		event.preventDefault();
		if (!ready || pending) return;
		const form = event.currentTarget;
		const values = new FormData(form, event.submitter);
		pending = true;
		failure = null;
		try {
			const result = await submit(values);
			if (!result.ok) failure = result.error;
		} catch {
			failure = { code: 'UNKNOWN', message: 'Something went wrong. Try again.' };
		} finally {
			pending = false;
		}
		if (failure) {
			await tick();
			const target =
				form.querySelector<HTMLElement>('[aria-invalid="true"]') ??
				form.querySelector<HTMLElement>('[data-error-summary]');
			target?.focus();
		}
	}
</script>

<!-- Passwords and codes never take the browser's native GET submission path. -->
<form method="post" novalidate onsubmit={handleSubmit} aria-busy={pending} class="space-y-5">
	{#if failure}
		<div data-error-summary tabindex="-1">
			{#if feedback}{@render feedback(failure)}{:else}<FormAlert>{failure.message}</FormAlert>{/if}
		</div>
	{/if}
	<fieldset disabled={!ready || pending} class="min-w-0 space-y-5">
		{@render children({ errors: failure?.fieldErrors ?? {}, pending })}
	</fieldset>
</form>
