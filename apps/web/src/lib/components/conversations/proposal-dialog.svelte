<script lang="ts">
	import { Dialog } from 'bits-ui';
	import { tick } from 'svelte';
	import {
		parseAbsolute,
		parseDateTime,
		toCalendarDateTime,
		toZoned
	} from '@internationalized/date';
	import {
		PROPOSAL_LOCATION_MAX,
		PROPOSAL_NOTE_MAX,
		ProposalSchema,
		SERVICE_TIME_ZONE,
		toFieldErrors,
		type ExchangeArrangement,
		type ProposalInput,
		type Result,
		type TransactionDetail
	} from '@karketplace/contracts';
	import FormAlert from '#lib/components/app/form-alert.svelte';
	import FormField from '#lib/components/app/form-field.svelte';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { Input } from '#lib/components/ui/input/index.ts';

	type Props = {
		label: string;
		visible: boolean;
		disabled: boolean;
		pending: boolean;
		base: ExchangeArrangement | null;
		save: (input: ProposalInput) => Promise<Result<TransactionDetail> | null>;
	};

	let { label, visible, disabled, pending, base, save }: Props = $props();
	const formId = $props.id();
	let open = $state(false);
	let when = $state('');
	let location = $state('');
	let note = $state('');
	let fields = $state<Record<string, string>>({});
	let message = $state<string>();

	function startDraft(next: boolean) {
		if (!next) return;
		when = base
			? toCalendarDateTime(parseAbsolute(base.scheduledAt, SERVICE_TIME_ZONE))
					.toString()
					.slice(0, 16)
			: '';
		location = base?.location ?? '';
		note = '';
		fields = {};
		message = undefined;
	}

	function scheduledInstant(value: string): string {
		try {
			return toZoned(parseDateTime(value), SERVICE_TIME_ZONE).toAbsoluteString();
		} catch {
			return '';
		}
	}

	async function focusError(form: HTMLFormElement) {
		await tick();
		form.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
	}

	async function submit(event: SubmitEvent & { currentTarget: HTMLFormElement }) {
		event.preventDefault();
		if (pending || disabled) return;
		const form = event.currentTarget;
		message = undefined;
		const parsed = await ProposalSchema['~standard'].validate({
			scheduledAt: scheduledInstant(when),
			location,
			note
		});
		if (parsed.issues) {
			fields = toFieldErrors(parsed.issues);
			await focusError(form);
			return;
		}
		fields = {};
		const result = await save(parsed.value);
		if (!result) return;
		if (result.ok) {
			open = false;
		} else {
			fields = result.error.fieldErrors ?? {};
			message = result.error.message;
			await focusError(form);
		}
	}
</script>

<Dialog.Root bind:open onOpenChange={startDraft}>
	{#if visible}
		<Dialog.Trigger>
			{#snippet child({ props })}
				<Button {...props} size="sm" {disabled}>{label}</Button>
			{/snippet}
		</Dialog.Trigger>
	{/if}

	<Dialog.Portal>
		<Dialog.Overlay class="fixed inset-0 z-50 bg-black/40" />
		<Dialog.Content
			class="market-dialog fixed top-1/2 left-1/2 z-50 max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 overflow-y-auto p-5 shadow-lg sm:p-6"
		>
			<Dialog.Title class="text-lg font-semibold">{label}</Dialog.Title>
			<Dialog.Description class="mt-1 text-sm text-muted-foreground">
				Only the participants can see the meeting details.
			</Dialog.Description>

			<form onsubmit={submit} novalidate class="mt-5 space-y-4">
				{#if message}<FormAlert>{message}</FormAlert>{/if}
				<FormField id={formId + '-time'} label="Date and time (KST)" error={fields.scheduledAt}>
					{#snippet children({ id, describedBy, invalid })}
						<Input
							{id}
							type="datetime-local"
							bind:value={when}
							aria-invalid={invalid}
							aria-describedby={describedBy}
							required
						/>
					{/snippet}
				</FormField>
				<FormField
					id={formId + '-place'}
					label="Meeting place"
					error={fields.location}
					description="Choose a public campus spot and leave out room numbers and private addresses."
				>
					{#snippet children({ id, describedBy, invalid })}
						<Input
							{id}
							bind:value={location}
							maxlength={PROPOSAL_LOCATION_MAX}
							aria-invalid={invalid}
							aria-describedby={describedBy}
							required
						/>
					{/snippet}
				</FormField>
				<FormField id={formId + '-note'} label="Note" optional error={fields.note}>
					{#snippet children({ id, describedBy, invalid })}
						<Input
							{id}
							bind:value={note}
							maxlength={PROPOSAL_NOTE_MAX}
							aria-invalid={invalid}
							aria-describedby={describedBy}
						/>
					{/snippet}
				</FormField>
				<div class="flex flex-wrap justify-end gap-2">
					<Dialog.Close>
						{#snippet child({ props })}
							<Button {...props} type="button" variant="ghost">Close</Button>
						{/snippet}
					</Dialog.Close>
					<Button type="submit" disabled={disabled || pending}>
						{pending ? 'Sending…' : 'Send proposal'}
					</Button>
				</div>
			</form>
		</Dialog.Content>
	</Dialog.Portal>
</Dialog.Root>
