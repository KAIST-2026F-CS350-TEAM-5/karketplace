<script lang="ts">
	import { Dialog } from 'bits-ui';
	import { tick } from 'svelte';
	import {
		REPORT_DETAILS_MAX,
		REPORT_REASONS,
		ReportSchema,
		toFieldErrors,
		type ReportReason,
		type ReportTargetType
	} from '@karketplace/contracts';
	import { createAction } from '#lib/client/action.svelte.ts';
	import FormAlert from '#lib/components/app/form-alert.svelte';
	import FormField from '#lib/components/app/form-field.svelte';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { Textarea } from '#lib/components/ui/textarea/index.ts';
	import { useGateway } from '#lib/gateway/context.ts';
	import { REPORT_REASON_LABELS, REPORT_TARGET_LABELS } from './report-labels.ts';

	let {
		targetType,
		targetId,
		targetLabel
	}: {
		targetType: ReportTargetType;
		targetId: string;
		targetLabel: string;
	} = $props();
	const gateway = useGateway();
	const save = createAction(gateway, gateway.createReport.bind(gateway));
	const restricted = $derived(
		gateway.session.status === 'authenticated' &&
			gateway.session.user.restrictions.some((item) => item.scope === 'ALL')
	);
	const formId = $props.id();
	let open = $state(false);
	let reason = $state<ReportReason | ''>('');
	let details = $state('');
	let errors = $state<Record<string, string>>({});
	let sent = $state(false);

	function reset(next: boolean) {
		if (!next) return;
		reason = '';
		details = '';
		errors = {};
		sent = false;
		save.reset();
	}

	async function submit(event: SubmitEvent & { currentTarget: HTMLFormElement }) {
		event.preventDefault();
		if (save.pending || restricted) return;
		const form = event.currentTarget;
		save.reset();
		const parsed = await ReportSchema['~standard'].validate({
			targetType,
			targetId,
			reason,
			details
		});
		if (parsed.issues) {
			errors = toFieldErrors(parsed.issues);
		} else {
			errors = {};
			const result = await save.submit(parsed.value);
			if (result?.ok) {
				sent = true;
				open = false;
				return;
			}
			if (result) errors = result.error.fieldErrors ?? {};
		}
		await tick();
		form.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
	}
</script>

<div class="flex flex-wrap items-center gap-2">
	<Dialog.Root bind:open onOpenChange={reset}>
		<Dialog.Trigger>
			{#snippet child({ props })}
				<Button {...props} size="sm" variant="ghost" disabled={save.pending}>Report</Button>
			{/snippet}
		</Dialog.Trigger>
		<Dialog.Portal>
			<Dialog.Overlay class="fixed inset-0 z-50 bg-black/40" />
			<Dialog.Content
				class="market-dialog fixed top-1/2 left-1/2 z-50 max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 overflow-y-auto p-5 shadow-lg"
			>
				<Dialog.Title class="text-lg font-semibold"
					>Report {REPORT_TARGET_LABELS[targetType].toLowerCase()}</Dialog.Title
				>
				<Dialog.Description class="mt-1 text-sm wrap-anywhere text-muted-foreground">
					An administrator will review your report about “{targetLabel}”.
				</Dialog.Description>
				{#if restricted}
					<FormAlert class="mt-4">Your account is restricted from sending reports.</FormAlert>
				{/if}
				<form onsubmit={submit} novalidate class="mt-4 space-y-4">
					{#if save.error}<FormAlert>{save.error.message}</FormAlert>{/if}
					<fieldset disabled={restricted || save.pending} class="space-y-4">
						<FormField id={formId + '-reason'} label="Reason" error={errors.reason}>
							{#snippet children({ id, describedBy, invalid })}
								<select
									{id}
									bind:value={reason}
									class="h-11 w-full rounded-lg border border-field-border bg-background px-3 aria-invalid:border-destructive"
									aria-invalid={invalid}
									aria-describedby={describedBy}
									required
								>
									<option value="">Choose a reason</option>
									{#each REPORT_REASONS as value (value)}
										<option {value}>{REPORT_REASON_LABELS[value]}</option>
									{/each}
								</select>
							{/snippet}
						</FormField>
						<FormField
							id={formId + '-details'}
							label="Details"
							optional={reason !== 'OTHER'}
							error={errors.details}
						>
							{#snippet children({ id, describedBy, invalid })}
								<Textarea
									{id}
									bind:value={details}
									maxlength={REPORT_DETAILS_MAX}
									required={reason === 'OTHER'}
									aria-invalid={invalid}
									aria-describedby={describedBy}
								/>
							{/snippet}
						</FormField>
					</fieldset>
					<div class="flex flex-wrap justify-end gap-2">
						<Dialog.Close>
							{#snippet child({ props })}
								<Button {...props} type="button" variant="ghost">Close</Button>
							{/snippet}
						</Dialog.Close>
						<Button type="submit" disabled={restricted || save.pending}>
							{save.pending ? 'Sending…' : 'Send report'}
						</Button>
					</div>
				</form>
			</Dialog.Content>
		</Dialog.Portal>
	</Dialog.Root>
	{#if sent}<span role="status" class="text-sm text-muted-foreground">Report sent.</span>{/if}
</div>
