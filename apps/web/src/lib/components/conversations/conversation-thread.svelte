<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { useQueryClient } from '@tanstack/svelte-query';
	import { MESSAGE_MAX, type ConversationDetail } from '@karketplace/contracts';
	import { createAction } from '#lib/client/action.svelte.ts';
	import { createClientMessageId } from '#lib/client/client-message-id.ts';
	import { privateQueryKey } from '#lib/client/query.svelte.ts';
	import FormAlert from '#lib/components/app/form-alert.svelte';
	import FormField from '#lib/components/app/form-field.svelte';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { Textarea } from '#lib/components/ui/textarea/index.ts';
	import { useGateway } from '#lib/gateway/context.ts';
	import type { SendMessageInput } from '#lib/gateway/types.ts';
	import { lockMessage, messageTime } from './conversation-display.ts';

	let {
		thread,
		viewerId,
		counterpartName
	}: {
		thread: ConversationDetail;
		viewerId: string;
		counterpartName: string;
	} = $props();
	const gateway = useGateway();
	const client = useQueryClient();
	const send = createAction(gateway, (id: string, input: SendMessageInput) =>
		gateway.sendMessage(id, input)
	);
	let body = $state('');
	let invalid = $state<string>();
	let history = $state<HTMLDivElement>();
	let visible = $state(false);
	let attempt: SendMessageInput | undefined;
	let acknowledged: string | undefined;
	let followsLatest = true;
	const latest = $derived(thread.messages.at(-1));

	onMount(() => {
		const checkVisibility = () => {
			visible = document.visibilityState === 'visible';
		};
		checkVisibility();
		document.addEventListener('visibilitychange', checkVisibility);
		return () => document.removeEventListener('visibilitychange', checkVisibility);
	});

	$effect(() => {
		const message = latest;
		if (!visible || !message || message.senderId === viewerId || message.id === acknowledged)
			return;
		const controller = new AbortController();
		const key = privateQueryKey(gateway, ['conversations', 'list']);
		const unread = privateQueryKey(gateway, ['unread-counts']);
		const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(15_000)]);
		void gateway.markConversationRead(thread.id, signal).then((result) => {
			if (!result.ok || signal.aborted) return;
			acknowledged = message.id;
			void client.invalidateQueries({ queryKey: key });
			void client.invalidateQueries({ queryKey: unread });
		});
		return () => controller.abort();
	});

	$effect(() => {
		if (latest && history) {
			void tick().then(() => {
				if (history && followsLatest) history.scrollTop = history.scrollHeight;
			});
		}
	});

	async function submit(event: SubmitEvent & { currentTarget: HTMLFormElement }) {
		event.preventDefault();
		if (thread.lock || send.pending) return;
		const field = event.currentTarget.querySelector('textarea');
		const input = body.trim();
		send.reset();
		invalid = !input
			? 'Write a message.'
			: input.length > MESSAGE_MAX
				? 'Message is too long.'
				: undefined;
		if (invalid) {
			field?.focus();
			return;
		}
		if (attempt?.body !== input)
			attempt = { body: input, clientMessageId: createClientMessageId() };
		followsLatest = true;
		const result = await send.submit(thread.id, attempt);
		if (result?.ok) {
			body = '';
			attempt = undefined;
		} else if (result) {
			invalid = result.error.fieldErrors?.body;
		}
		await tick();
		field?.focus();
	}
</script>

<div class="market-thread-body flex min-h-0 flex-1 flex-col">
	<!-- svelte-ignore a11y_no_noninteractive_tabindex (Make the scrollable history keyboard accessible.) -->
	<div
		bind:this={history}
		role="log"
		aria-label="Message history"
		tabindex="0"
		onscroll={(event) => {
			const box = event.currentTarget;
			followsLatest = box.scrollHeight - box.scrollTop - box.clientHeight < 40;
		}}
		class="market-history min-h-0 flex-1 overflow-y-auto p-4"
	>
		{#if thread.messages.length}
			<ol class="space-y-4" aria-label="Messages">
				{#each thread.messages as message (message.id)}
					{@const own = (message.senderId ?? message.actorId) === viewerId}
					<li class="flex {own ? 'justify-end' : 'justify-start'}">
						<div
							data-own={own}
							class="max-w-[90%] space-y-1 rounded-xl px-3 py-2 sm:max-w-[75%] {own
								? 'bg-primary text-white'
								: 'bg-white'}"
						>
							<p class="text-xs font-medium wrap-anywhere opacity-80">
								{own
									? 'You'
									: message.senderId || message.actorId
										? counterpartName
										: 'Karketplace'}
								·
								<time datetime={message.createdAt}
									>{messageTime.format(new Date(message.createdAt))}</time
								>
							</p>
							<p
								class="text-sm wrap-anywhere whitespace-pre-wrap"
								class:font-semibold={message.senderId === null}
							>
								{message.body}
							</p>
						</div>
					</li>
				{/each}
			</ol>
		{:else}
			<p class="text-sm text-muted-foreground">No messages yet.</p>
		{/if}
	</div>
	{#if thread.lock}
		<FormAlert tone="info" title="Read-only conversation">{lockMessage[thread.lock]}</FormAlert>
	{:else}
		<form
			method="post"
			novalidate
			onsubmit={submit}
			aria-busy={send.pending}
			class="market-composer space-y-2 p-3"
		>
			{#if send.error}<FormAlert>{send.error.message}</FormAlert>{/if}
			<FormField
				id="message-body"
				label="Message"
				error={invalid}
				description="Keep passwords, verification codes and private contact details out of chat."
				hideLabel
			>
				{#snippet children({ id, describedBy, invalid: hasError })}
					<div class="flex items-end gap-2">
						<Textarea
							{id}
							name="body"
							placeholder="Type message…"
							class="max-h-[25dvh] min-h-11 min-w-0 flex-1 overflow-y-auto rounded-[1.375rem] bg-muted"
							bind:value={body}
							onkeydown={(event) => {
								if (
									event.key === 'Enter' &&
									!event.shiftKey &&
									!event.isComposing &&
									event.keyCode !== 229
								) {
									event.preventDefault();
									event.currentTarget.form?.requestSubmit();
								}
							}}
							maxlength={MESSAGE_MAX}
							required
							readonly={send.pending}
							aria-describedby={describedBy}
							aria-invalid={hasError}
						/>
						<Button type="submit" class="h-11 rounded-full" disabled={send.pending}
							>{send.pending ? 'Sending…' : 'Send message'}</Button
						>
					</div>
				{/snippet}
			</FormField>
		</form>
	{/if}
</div>
