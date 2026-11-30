<script lang="ts">
	import { tick } from 'svelte';
	import { resolve } from '$app/paths';
	import { MESSAGE_MAX, type GatewayError } from '@karketplace/contracts';
	import { createAction } from '#lib/client/action.svelte.ts';
	import FormAlert from '#lib/components/app/form-alert.svelte';
	import FormField from '#lib/components/app/form-field.svelte';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { Textarea } from '#lib/components/ui/textarea/index.ts';
	import { useGateway } from '#lib/gateway/context.ts';

	let { requestId, requesterName }: { requestId: string; requesterName: string } = $props();
	const gateway = useGateway();
	const send = createAction(gateway, (id: string, body: string) =>
		gateway.respondToRequest(id, body)
	);
	let message = $state('');
	let conversationId = $state<string>();
	let invalid = $state<string>();
	let failure = $state.raw<GatewayError | null>(null);
	let receipt = $state<HTMLElement>();

	async function submit(event: SubmitEvent & { currentTarget: HTMLFormElement }) {
		event.preventDefault();
		if (conversationId || send.pending) return;
		const form = event.currentTarget;
		const input = message.trim();
		failure = null;
		invalid = !input
			? 'Write a message.'
			: input.length > MESSAGE_MAX
				? 'Message is too long.'
				: undefined;
		if (!invalid) {
			const result = await send.submit(requestId, input);
			if (!result) return;
			if (result.ok) {
				conversationId = result.data.conversationId;
				await tick();
				receipt?.focus();
				return;
			}
			failure = result.error;
			invalid = result.error.fieldErrors?.message;
		}
		await tick();
		const target =
			form.querySelector<HTMLElement>('[aria-invalid="true"]') ??
			form.querySelector<HTMLElement>('[data-response-error]');
		target?.focus();
	}
</script>

<section aria-labelledby="request-response-heading" class="space-y-3 border-t pt-4">
	<h2 id="request-response-heading" class="font-semibold">Respond to this request</h2>
	{#if conversationId}
		<div bind:this={receipt} tabindex="-1">
			<FormAlert tone="success" title="Response sent"
				>Your message was sent to {requesterName}.</FormAlert
			>
		</div>
		<Button href={resolve('/(app)/conversations/[conversationId]', { conversationId })}>
			Open conversation
		</Button>
	{:else}
		<form method="post" novalidate onsubmit={submit} aria-busy={send.pending} class="space-y-3">
			{#if failure}
				<div data-response-error tabindex="-1"><FormAlert>{failure.message}</FormAlert></div>
			{/if}
			<FormField
				id="request-response-message"
				label="Message"
				error={invalid}
				description="Only you and {requesterName} can read your conversation. Keep passwords and private contact details out of the message."
			>
				{#snippet children({ id, describedBy, invalid: hasError })}
					<Textarea
						{id}
						name="message"
						bind:value={message}
						maxlength={MESSAGE_MAX}
						required
						disabled={send.pending}
						aria-describedby={describedBy}
						aria-invalid={hasError}
					/>
				{/snippet}
			</FormField>
			<Button type="submit" size="lg" class="h-12 w-full rounded-full" disabled={send.pending}
				>{send.pending ? 'Sending…' : 'Send response'}</Button
			>
		</form>
	{/if}
</section>
