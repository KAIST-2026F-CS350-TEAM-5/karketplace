<script lang="ts">
	import { Dialog } from 'bits-ui';
	import { tick } from 'svelte';
	import {
		LiftRestrictionSchema,
		MODERATION_NOTE_MAX,
		RESTRICTION_DURATION_DAYS,
		RESTRICTION_REASON_MAX,
		RESTRICTION_SCOPES,
		RemoveContentSchema,
		ResolveReportSchema,
		RestrictionSchema,
		SERVICE_TIME_ZONE,
		toFieldErrors,
		type Report,
		type RestrictionInput,
		type RestrictionScope,
		type UserRestriction
	} from '@karketplace/contracts';
	import { createAction } from '#lib/client/action.svelte.ts';
	import FormAlert from '#lib/components/app/form-alert.svelte';
	import FormField from '#lib/components/app/form-field.svelte';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { Textarea } from '#lib/components/ui/textarea/index.ts';
	import { useGateway } from '#lib/gateway/context.ts';
	import { RESTRICTION_LABELS } from './report-labels.ts';

	type Choice =
		| { kind: 'lift'; restrictionId: string }
		| { kind: 'restrict' }
		| { kind: 'remove' | 'resolve' };
	type Decision =
		| { kind: 'restrict'; input: RestrictionInput }
		| { kind: 'lift'; restrictionId: string; note: string }
		| { kind: 'remove' | 'resolve'; note: string };
	const dialog = {
		remove: {
			title: 'Remove reported content?',
			description: 'Remove this content from the marketplace and record your reason.',
			label: 'Note for the record',
			confirm: 'Confirm removal'
		},
		restrict: {
			title: 'Restrict account',
			description:
				'Choose which actions to restrict and for how long. The account owner can see your reason.',
			label: 'Reason for the restriction',
			confirm: 'Apply restriction'
		},
		lift: {
			title: 'Lift restriction?',
			description: 'End this restriction on the reported account.',
			label: 'Note',
			confirm: 'Confirm lift'
		},
		resolve: {
			title: 'Resolve report?',
			description: 'Record the outcome or why the report was resolved without action.',
			label: 'Resolution note',
			confirm: 'Confirm resolution'
		}
	} as const;
	const noteSchemas = {
		remove: RemoveContentSchema,
		lift: LiftRestrictionSchema,
		resolve: ResolveReportSchema
	};
	const date = new Intl.DateTimeFormat('en', {
		dateStyle: 'medium',
		timeStyle: 'short',
		timeZone: SERVICE_TIME_ZONE
	});
	const selectClass =
		'h-11 w-full rounded-lg border border-field-border bg-background px-3 aria-invalid:border-destructive';
	let { report }: { report: Report } = $props();
	const gateway = useGateway();
	const formId = $props.id();
	const isOpen = $derived(report.status === 'OPEN');
	const removable = $derived(
		report.target.type !== 'USER' &&
			report.target.status !== null &&
			report.target.status !== 'REMOVED'
	);
	let choice = $state<Choice>({ kind: 'resolve' });
	const copy = $derived(dialog[choice.kind]);
	let open = $state(false);
	let note = $state('');
	let scope = $state<RestrictionScope>('POST_CONTENT');
	let durationDays = $state<number | null>(RESTRICTION_DURATION_DAYS[2]);
	let errors = $state<Record<string, string>>({});
	let trigger: HTMLElement | null = null;
	let actionsRegion: HTMLElement;

	const save = createAction(gateway, (id: string, decision: Decision) => {
		switch (decision.kind) {
			case 'remove':
				return gateway.moderateRemoveContent(id, decision.note);
			case 'restrict':
				return gateway.moderateRestrict(id, decision.input);
			case 'lift':
				return gateway.moderateLiftRestriction(id, decision.restrictionId, decision.note);
			case 'resolve':
				return gateway.resolveReport(id, decision.note);
		}
	});

	function choose(next: Choice, element: HTMLElement) {
		if (save.pending) return;
		choice = next;
		trigger = element;
		note = '';
		scope = 'POST_CONTENT';
		durationDays = RESTRICTION_DURATION_DAYS[2];
		errors = {};
		save.reset();
		open = true;
	}

	function active(restriction: UserRestriction) {
		return (
			restriction.revokedAt === null &&
			(restriction.endsAt === null || Date.parse(restriction.endsAt) > Date.now())
		);
	}

	async function submit(event: SubmitEvent & { currentTarget: HTMLFormElement }) {
		event.preventDefault();
		if (save.pending || !isOpen) return;
		const form = event.currentTarget;
		const id = report.id;
		const decision = choice;
		save.reset();
		errors = {};
		let input: Decision | undefined;
		if (decision.kind === 'restrict') {
			const parsed = await RestrictionSchema['~standard'].validate({
				userId: report.target.owner.id,
				scope,
				durationDays,
				reason: note
			});
			if (parsed.issues) errors = toFieldErrors(parsed.issues);
			else input = { kind: 'restrict', input: parsed.value };
		} else {
			const parsed = await noteSchemas[decision.kind]['~standard'].validate({ note });
			if (parsed.issues) errors = toFieldErrors(parsed.issues);
			else input = { ...decision, note: parsed.value.note };
		}
		if (input) {
			const result = await save.submit(id, input);
			if (result?.ok) {
				open = false;
				return;
			}
			if (result) errors = result.error.fieldErrors ?? {};
		}
		await tick();
		form.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
	}
</script>

<section
	bind:this={actionsRegion}
	tabindex="-1"
	class="market-surface space-y-3 border p-4"
	aria-labelledby="decisions-title"
>
	<h2 id="decisions-title" class="font-semibold">Moderation actions</h2>
	{#if isOpen}
		<div class="flex flex-wrap gap-2">
			{#if removable}<Button
					size="sm"
					variant="outline"
					aria-haspopup="dialog"
					disabled={save.pending}
					onclick={(event) => choose({ kind: 'remove' }, event.currentTarget)}
					>Remove content</Button
				>{/if}
			<Button
				size="sm"
				variant="outline"
				aria-haspopup="dialog"
				disabled={save.pending}
				onclick={(event) => choose({ kind: 'restrict' }, event.currentTarget)}
				>Restrict account</Button
			>
			<Button
				size="sm"
				aria-haspopup="dialog"
				disabled={save.pending}
				onclick={(event) => choose({ kind: 'resolve' }, event.currentTarget)}>Resolve report</Button
			>
		</div>
	{:else}
		<p class="text-sm text-muted-foreground">This report is resolved.</p>
	{/if}
</section>

<section class="market-surface space-y-3 border p-4" aria-labelledby="restrictions-title">
	<h2 id="restrictions-title" class="font-semibold">Account restrictions</h2>
	{#if report.ownerRestrictions.length}
		<ul class="space-y-2">
			{#each report.ownerRestrictions as restriction (restriction.id)}
				<li class="space-y-1 rounded-lg bg-muted p-3 text-sm">
					<p class="font-medium">{RESTRICTION_LABELS[restriction.scope]}</p>
					<p class="wrap-anywhere">{restriction.reason}</p>
					<p class="text-xs text-muted-foreground">
						{#if restriction.revokedAt}
							Lifted <time datetime={restriction.revokedAt}
								>{date.format(new Date(restriction.revokedAt))} KST</time
							>
						{:else if restriction.endsAt}
							{active(restriction) ? 'Until' : 'Ended'}
							<time datetime={restriction.endsAt}
								>{date.format(new Date(restriction.endsAt))} KST</time
							>
						{:else}
							Permanent until lifted
						{/if}
					</p>
					{#if isOpen && active(restriction)}
						<Button
							size="sm"
							variant="ghost"
							aria-haspopup="dialog"
							disabled={save.pending}
							onclick={(event) =>
								choose({ kind: 'lift', restrictionId: restriction.id }, event.currentTarget)}
							>Lift restriction</Button
						>
					{/if}
				</li>
			{/each}
		</ul>
	{:else}
		<p class="text-sm text-muted-foreground">No restrictions recorded.</p>
	{/if}
</section>

<Dialog.Root bind:open>
	<Dialog.Portal>
		<Dialog.Overlay class="fixed inset-0 z-50 bg-black/40" />
		<Dialog.Content
			class="market-dialog fixed top-1/2 left-1/2 z-50 max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 overflow-y-auto p-5 shadow-lg"
			onCloseAutoFocus={(event) => {
				event.preventDefault();
				(trigger?.isConnected ? trigger : actionsRegion)?.focus();
			}}
		>
			<Dialog.Title class="text-lg font-semibold">{copy.title}</Dialog.Title>
			<Dialog.Description class="mt-1 text-sm text-muted-foreground"
				>{copy.description}</Dialog.Description
			>
			<form onsubmit={submit} novalidate class="mt-4 space-y-4">
				{#if save.error}<FormAlert>{save.error.message}</FormAlert>{/if}
				<fieldset disabled={save.pending} class="space-y-4">
					{#if choice.kind === 'restrict'}
						<FormField id={formId + '-scope'} label="Scope" error={errors.scope}>
							{#snippet children({ id, describedBy, invalid })}
								<select
									{id}
									bind:value={scope}
									class={selectClass}
									aria-invalid={invalid}
									aria-describedby={describedBy}
								>
									{#each RESTRICTION_SCOPES as value (value)}
										<option {value}>{RESTRICTION_LABELS[value]}</option>
									{/each}
								</select>
							{/snippet}
						</FormField>
						<FormField
							id={formId + '-duration'}
							label="Duration"
							error={errors.durationDays ?? errors.duration}
						>
							{#snippet children({ id, describedBy, invalid })}
								<select
									{id}
									bind:value={durationDays}
									class={selectClass}
									aria-invalid={invalid}
									aria-describedby={describedBy}
								>
									{#each RESTRICTION_DURATION_DAYS as days (days)}
										<option value={days}>{days} {days === 1 ? 'day' : 'days'}</option>
									{/each}
									<option value={null}>Permanent until lifted</option>
								</select>
							{/snippet}
						</FormField>
					{/if}
					<FormField
						id={formId + '-note'}
						label={copy.label}
						optional={choice.kind === 'lift'}
						error={choice.kind === 'restrict' ? errors.reason : errors.note}
					>
						{#snippet children({ id, describedBy, invalid })}
							<Textarea
								{id}
								bind:value={note}
								required={choice.kind !== 'lift'}
								maxlength={choice.kind === 'restrict'
									? RESTRICTION_REASON_MAX
									: MODERATION_NOTE_MAX}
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
					<Button
						type="submit"
						variant={choice.kind === 'remove' ? 'destructive' : 'default'}
						disabled={save.pending || !isOpen}
					>
						{save.pending ? 'Saving…' : copy.confirm}
					</Button>
				</div>
			</form>
		</Dialog.Content>
	</Dialog.Portal>
</Dialog.Root>
